package com.tradetrail.application.after_sale;

import com.tradetrail.application.order.OrderService;
import com.tradetrail.application.payment.PaymentService;
import com.tradetrail.domain.TradeFailure;
import com.tradetrail.domain.after_sale.AfterSale;
import com.tradetrail.domain.after_sale.AfterSaleStore;
import java.util.List;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 售后申请先冻结履约，商家审核通过时在同一事务中完成模拟退款。
 */
@Service
public class AfterSaleService {
    private final AfterSaleStore cases;
    private final OrderService orders;
    private final PaymentService payments;
    private final int days;

    public AfterSaleService(AfterSaleStore cases, OrderService orders, PaymentService payments,
            @Value("${tradetrail.after-sale-days:15}") int days) {
        this.cases = cases;
        this.orders = orders;
        this.payments = payments;
        this.days = days;
    }

    @Transactional
    public AfterSale apply(long orderId, String customer, String reason) {
        var o = orders.lock(orderId);
        orders.get(orderId, customer);
        if (reason == null || reason.isBlank() || reason.length() > 500) {
            throw new TradeFailure("INVALID_REASON", "售后原因须为 1 至 500 字");
        }
        var prior = cases.byOrder(orderId);
        if (prior.isPresent()) {
            return prior.get();
        }
        if (!List.of("AWAITING_SHIPMENT", "SHIPPED", "COMPLETED").contains(o.status())) {
            throw new TradeFailure("ORDER_TRANSITION_DENIED", "当前订单不可售后", o.status(), o.allowedActions());
        }
        if (o.completedAt() != null && o.completedAt().plusDays(days).isBefore(orders.now())) {
            throw new TradeFailure("AFTER_SALE_EXPIRED", "已超过配置的售后申请期限");
        }
        orders.hold(orderId, true);
        var result = cases.create(orderId, customer, reason.strip());
        cases.action(result.id(), "APPLIED", customer, reason);
        return result;
    }

    public AfterSale get(long order, String customer) {
        orders.get(order, customer);
        return cases.byOrder(order).orElseThrow(() -> new TradeFailure("AFTER_SALE_NOT_FOUND", "售后不存在"));
    }

    public AfterSale find(long id) {
        return cases.find(id).orElseThrow(() -> new TradeFailure("AFTER_SALE_NOT_FOUND", "售后不存在"));
    }

    public List<AfterSale> list() {
        return cases.list();
    }

    @Transactional
    public AfterSale decide(long id, boolean approve, String reason, String actor) {
        var c = find(id);
        orders.lock(c.orderId());
        c = find(id);
        if (reason == null || reason.isBlank() || reason.length() > 500) {
            throw new TradeFailure("INVALID_REASON", "请填写审核原因");
        }
        require(c, "APPLIED");
        boolean restock = false;
        String status = "REJECTED";
        if (approve) {
            restock = "AWAITING_SHIPMENT".equals(orders.find(c.orderId()).status());
            payments.refundOrder(c.orderId(), id);
            orders.refunded(c.orderId(), restock);
            status = "REFUNDED";
        } else {
            orders.hold(c.orderId(), false);
        }
        cases.update(id, status, reason, restock);
        cases.action(id, status, actor, reason);
        return find(id);
    }

    private void require(AfterSale c, String expected) {
        if (!expected.equals(c.status())) {
            throw new TradeFailure("AFTER_SALE_TRANSITION_DENIED", "售后状态不允许此操作", c.status(), List.of());
        }
    }
}
