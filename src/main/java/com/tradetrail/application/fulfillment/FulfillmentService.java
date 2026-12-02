package com.tradetrail.application.fulfillment;

import com.tradetrail.application.integration.CommandService;
import com.tradetrail.application.order.OrderService;
import com.tradetrail.domain.TradeFailure;
import com.tradetrail.domain.fulfillment.Shipment;
import com.tradetrail.domain.fulfillment.ShipmentStore;
import com.tradetrail.domain.fulfillment.Tracking;
import com.tradetrail.domain.fulfillment.TrackingStore;
import com.tradetrail.domain.order.Order;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 运单创建与订单状态同步，轨迹摘要不因迟到事件倒退。
 */
@Service
public class FulfillmentService {
    public record ShipmentDetail(Shipment shipment, List<Tracking> timeline) {
    }

    private final OrderService orders;
    private final TrackingStore tracking;
    private final ShipmentStore shipments;
    private final CommandService commands;

    public FulfillmentService(OrderService orders, TrackingStore tracking, ShipmentStore shipments,
            CommandService commands) {
        this.orders = orders;
        this.tracking = tracking;
        this.shipments = shipments;
        this.commands = commands;
    }

    @Transactional
    public Order ship(long id) {
        return ship(id, "merchant");
    }

    @Transactional
    public Order ship(long id, String actor) {
        var o = orders.lock(id);
        if ("SHIPPED".equals(o.status())) {
            return o;
        }
        String no = "MOCK-" + UUID.randomUUID();
        var result = orders.ship(id, no, actor);
        shipments.create(id, no);
        return result;
    }

    public List<Tracking> timeline(long id, String customer) {
        orders.get(id, customer);
        return shipments.byOrder(id).map(s -> tracking.byTrackingNo(s.trackingNo())).orElse(List.of());
    }

    public ShipmentDetail shipmentDetail(long id) {
        return shipments.byOrder(id)
                .map(s -> new ShipmentDetail(s, tracking.byTrackingNo(s.trackingNo())))
                .orElseGet(() -> new ShipmentDetail(null, List.of()));
    }

    public List<ShipmentStore.WorkOrder> recentWork() {
        return shipments.recentWork();
    }

    public List<String> allowedTrackingStatuses(Shipment shipment) {
        if (shipment == null) {
            return List.of();
        }
        return switch (shipment.status()) {
            case "CREATED" -> List.of("PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION");
            case "PICKED_UP", "IN_TRANSIT" -> List.of("IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION");
            case "OUT_FOR_DELIVERY" -> List.of("OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION");
            case "EXCEPTION" -> List.of("RESUMED", "EXCEPTION");
            default -> List.of();
        };
    }

    @Transactional
    public Tracking recordByOrder(long id, String status, String location) {
        orders.lock(id);
        var shipment = shipments.byOrder(id)
                .orElseThrow(() -> new TradeFailure("SHIPMENT_NOT_READY", "请先为订单发货"));
        var event = new Tracking(UUID.randomUUID().toString(), shipment.trackingNo(), status, location.strip(),
                LocalDateTime.now(Clock.systemUTC()));
        validateTracking(event);
        if (!allowedTrackingStatuses(shipment).contains(status)) {
            throw new TradeFailure("TRACKING_TRANSITION_DENIED", "当前运单状态不允许登记此节点，请刷新物流状态");
        }
        applyTracking(event, shipment);
        return event;
    }

    public Optional<Shipment> shipment(long id, String customer) {
        orders.get(id, customer);
        return shipments.byOrder(id);
    }

    @Transactional
    public void receive(Tracking e) {
        validateTracking(e);
        var shipment = shipments.byTracking(e.trackingNo())
                .orElseThrow(() -> new TradeFailure("TRACKING_NOT_FOUND", "运单不存在"));
        orders.lock(shipment.orderId());
        applyTracking(e, shipments.byOrder(shipment.orderId()).orElseThrow());
    }

    private void validateTracking(Tracking e) {
        if (e == null || e.status() == null || e.eventId() == null || e.eventId().isBlank()
                || e.eventId().length() > 100 || e.trackingNo() == null || e.occurredAt() == null
                || e.location() == null || e.location().isBlank() || e.location().length() > 120
                || !List.of("PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION", "RESUMED")
                        .contains(e.status())) {
            throw new TradeFailure("INVALID_TRACKING_EVENT", "物流事件不合法");
        }
    }

    private void applyTracking(Tracking e, Shipment s) {
        commands.lock("tracking:" + e.eventId(), e.toString());
        if (e.occurredAt().isAfter(orders.now().plusMinutes(5))) {
            throw new TradeFailure("INVALID_TRACKING_EVENT", "物流发生时间超出允许范围");
        }
        if (!tracking.add(e)) {
            return;
        }
        if ("DELIVERED".equals(s.status())
                || s.lastOccurredAt() != null && e.occurredAt().isBefore(s.lastOccurredAt())) {
            return;
        }
        int progress = switch (e.status()) {
            case "PICKED_UP" -> 1;
            case "IN_TRANSIT", "RESUMED" -> 2;
            case "OUT_FOR_DELIVERY" -> 3;
            case "DELIVERED" -> 4;
            default -> s.progress();
        };
        if ("RESUMED".equals(e.status()) && !"EXCEPTION".equals(s.status())) {
            throw new TradeFailure("INVALID_TRACKING_EVENT", "只有异常运单可以恢复");
        }
        if (!"EXCEPTION".equals(e.status()) && !"RESUMED".equals(e.status()) && progress < s.progress()) {
            return;
        }
        String status = "RESUMED".equals(e.status()) ? (s.progress() >= 3 ? "OUT_FOR_DELIVERY" : "IN_TRANSIT")
                : e.status();
        shipments.update(s.orderId(), status, Math.max(progress, s.progress()), e.occurredAt(),
                "DELIVERED".equals(status));
    }
}
