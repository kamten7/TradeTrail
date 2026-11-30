package com.tradetrail.application.payment;

import com.tradetrail.domain.payment.PaymentAttempt;
import com.tradetrail.domain.payment.PaymentStore;
import com.tradetrail.domain.payment.RefundAttempt;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * 支付和退款查询与命令处理分开，返回已有渠道事实。
 */
@Service
public class PaymentQueryService {
    private final PaymentStore store;

    public PaymentQueryService(PaymentStore store) {
        this.store = store;
    }

    public Optional<PaymentAttempt> payment(long order) {
        return store.byOrder(order);
    }

    public Optional<RefundAttempt> refund(long order) {
        return store.byOrder(order).flatMap(p -> store.refundForPayment(p.id()));
    }
}
