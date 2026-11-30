package com.tradetrail;

import com.tradetrail.application.order.OrderService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 定时任务扫描待处理记录，执行前由应用服务复核当前状态。
 */
@Component
@EnableScheduling
@ConditionalOnProperty(name = "tradetrail.jobs.enabled", havingValue = "true", matchIfMissing = true)
public class TradeJobs {
    private static final Logger LOG = LoggerFactory.getLogger(TradeJobs.class);
    private final OrderService orders;

    public TradeJobs(OrderService orders) {
        this.orders = orders;
    }

    @Scheduled(fixedDelayString = "${tradetrail.jobs.lifecycle-delay-ms:10000}")
    public void lifecycle() {
        for (long id : orders.expired()) {
            try {
                orders.expire(id);
            } catch (Exception e) {
                LOG.error("订单超时处理失败 orderId={}", id, e);
            }
        }
    }
}
