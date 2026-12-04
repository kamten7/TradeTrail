package com.tradetrail.domain.fulfillment;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/**
 * 定义履约数据访问端口，使业务规则不依赖数据库实现。
 */
public interface ShipmentStore {
    record WorkOrder(String orderNo, String orderStatus, boolean fulfillmentHold, String trackingNo,
            String shipmentStatus) {
    }

    List<WorkOrder> recentWork();
    Optional<Shipment> byOrder(long id);

    Optional<Shipment> byTracking(String no);

    void create(long order, String no);

    void update(long order, String status, int progress, LocalDateTime occurred, boolean delivered);
}
