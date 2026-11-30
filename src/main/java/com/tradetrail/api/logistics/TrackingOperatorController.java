package com.tradetrail.api.logistics;

import com.tradetrail.application.fulfillment.FulfillmentService;
import com.tradetrail.domain.fulfillment.Tracking;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class TrackingOperatorController {
    private final FulfillmentService fulfillment;

    public TrackingOperatorController(FulfillmentService fulfillment) {
        this.fulfillment = fulfillment;
    }

    public record Entry(@NotBlank @Size(max = 100) String trackingNo, @NotBlank String status,
            @NotBlank @Size(max = 120) String location) {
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
