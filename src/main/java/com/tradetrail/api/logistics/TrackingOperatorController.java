package com.tradetrail.api.logistics;

import com.tradetrail.application.fulfillment.FulfillmentService;
import com.tradetrail.application.order.OrderService;
import com.tradetrail.domain.fulfillment.ShipmentStore.WorkOrder;
import com.tradetrail.domain.fulfillment.Tracking;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class TrackingOperatorController {
    private final FulfillmentService fulfillment;
    private final OrderService orders;

    public TrackingOperatorController(FulfillmentService fulfillment, OrderService orders) {
        this.fulfillment = fulfillment;
        this.orders = orders;
    }

    public record OrderDetail(String orderNo, String orderStatus, boolean fulfillmentHold, String address,
            String trackingNo, FulfillmentService.ShipmentDetail logistics, List<String> allowedTrackingStatuses) {
    }

    @GetMapping("/logistics/orders")
    public List<WorkOrder> list() {
        return fulfillment.recentWork();
    }

    @GetMapping("/logistics/orders/{id}")
    public OrderDetail order(@PathVariable long id) {
        var order = orders.find(id);
        var detail = fulfillment.shipmentDetail(id);
        return new OrderDetail(Long.toString(order.id()), order.status(), order.fulfillmentHold(), order.address(),
                order.trackingNo(), detail, fulfillment.allowedTrackingStatuses(detail.shipment()));
    }

    public record Entry(@NotBlank @Size(max = 100) String trackingNo, @NotBlank String status,
            @NotBlank @Size(max = 120) String location) {
    }

    public record OrderEntry(@NotBlank String status, @NotBlank @Size(max = 120) String location) {
    }

    @PostMapping("/logistics/orders/{id}/shipments")
    @ResponseStatus(HttpStatus.CREATED)
    public OrderDetail ship(@PathVariable long id, Principal principal) {
        fulfillment.ship(id, principal.getName());
        return order(id);
    }

    @PostMapping("/logistics/orders/{id}/tracking")
    @ResponseStatus(HttpStatus.CREATED)
    public Tracking recordByOrder(@PathVariable long id, @Valid @RequestBody OrderEntry entry) {
        return fulfillment.recordByOrder(id, entry.status(), entry.location());
    }

    @PostMapping("/logistics/tracking")
    @ResponseStatus(HttpStatus.CREATED)
    public Tracking record(@Valid @RequestBody Entry entry) {
        var tracking = new Tracking(UUID.randomUUID().toString(), entry.trackingNo().strip(), entry.status(),
                entry.location().strip(), LocalDateTime.now(Clock.systemUTC()));
        fulfillment.receive(tracking);
        return tracking;
    }
}
