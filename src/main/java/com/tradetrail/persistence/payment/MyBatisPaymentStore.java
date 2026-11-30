package com.tradetrail.persistence.payment;

import com.tradetrail.domain.payment.PaymentAttempt;
import com.tradetrail.domain.payment.PaymentStore;
import com.tradetrail.domain.payment.RefundAttempt;
import java.util.Optional;
import org.springframework.stereotype.Repository;

/**
 * 将支付、通知和退款事实映射到各自记录。
 */
@Repository
public class MyBatisPaymentStore implements PaymentStore {
    private final PaymentMapper mapper;

    public MyBatisPaymentStore(PaymentMapper mapper) {
        this.mapper = mapper;
    }

    public Optional<PaymentAttempt> byOrder(long id) {
        return Optional.ofNullable(mapper.byOrder(id));
    }

    public Optional<PaymentAttempt> find(String id) {
        return Optional.ofNullable(mapper.find(id));
    }

    public void create(PaymentAttempt a) {
        mapper.create(a);
    }

    public void providerResult(String id, String status) {
        mapper.provider(id, status);
    }

    public void status(String id, String status) {
        mapper.status(id, status);
    }

    public Optional<RefundAttempt> refundForPayment(String id) {
        return Optional.ofNullable(mapper.refundForPayment(id));
    }

    public void createRefund(RefundAttempt r) {
        mapper.createRefund(r);
    }
}
