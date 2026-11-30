package com.tradetrail.application.payment;

import com.tradetrail.application.order.OrderService;
import com.tradetrail.domain.TradeFailure;
import com.tradetrail.domain.order.Order;
import com.tradetrail.domain.payment.PaymentAttempt;
import com.tradetrail.domain.payment.PaymentStore;
import com.tradetrail.domain.payment.RefundAttempt;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PaymentService {
    private final PaymentStore store;
    private final OrderService orders;

    public PaymentService(PaymentStore store, OrderService orders) {
        this.store = store;
        this.orders = orders;
    }

    @Transactional
    public PaymentAttempt create(long orderId, String customer) {
        var order = orders.lock(orderId);
        orders.get(orderId, customer);
        var existing = store.byOrder(orderId);
        if (existing.isPresent()) {
            return existing.get();
        }
        requirePayable(order);
        var payment = new PaymentAttempt(UUID.randomUUID().toString(), orderId, "MOCK", order.totalCents(),
                "INITIATED", "PENDING");
        store.create(payment);
        return payment;
    }

    @Transactional
    public PaymentAttempt simulate(String id, String customer, boolean success) {
        var payment = find(id);
        var order = orders.lock(payment.orderId());
        orders.get(order.id(), customer);
        payment = find(id);
        if ("SUCCEEDED".equals(payment.status())) {
            return payment;
        }
        requirePayable(order);
        if (success) {
            orders.paid(order.id());
            store.status(id, "SUCCEEDED");
        }
        store.providerResult(id, success ? "SUCCEEDED" : "FAILED");
        return find(id);
    }

    @Transactional
    public void refundOrder(long orderId, long caseId) {
        orders.lock(orderId);
        var payment = store.byOrder(orderId)
                .filter(p -> "SUCCEEDED".equals(p.status()))
                .orElseThrow(() -> new TradeFailure("REFUND_DENIED", "订单未收款"));
        if (store.refundForPayment(payment.id()).isEmpty()) {
            store.createRefund(new RefundAttempt(UUID.randomUUID().toString(), payment.id(), orderId, caseId,
                    payment.amountCents(), "SUCCEEDED", "AFTER_SALE", 1, null));
        }
    }

    private PaymentAttempt find(String id) {
        return store.find(id).orElseThrow(() -> new TradeFailure("PAYMENT_NOT_FOUND", "支付不存在"));
    }

    private void requirePayable(Order order) {
        if (!"PENDING_PAYMENT".equals(order.status()) || !order.payDeadline().isAfter(orders.now())) {
            throw new TradeFailure("ORDER_TRANSITION_DENIED", "订单不可支付", order.status(), order.allowedActions());
        }
    }
}
