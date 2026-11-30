package com.tradetrail.domain.payment;

import java.util.Optional;

/**
 * 定义支付数据访问端口，使业务规则不依赖数据库实现。
 */
public interface PaymentStore {
    Optional<PaymentAttempt> byOrder(long order);

    Optional<PaymentAttempt> find(String id);

    void create(PaymentAttempt attempt);

    void providerResult(String id, String result);

    void status(String id, String status);


    Optional<RefundAttempt> refundForPayment(String payment);

    void createRefund(RefundAttempt refund);

}
