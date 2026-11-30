package com.tradetrail.api;

import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class RecordTrackingApiTest extends ApiTestBase {
    @Test
    void recordsOnlyForOperatorAndReplaysSameNode() throws Exception {
        var order = shippedOrder();
        var path = "/logistics/tracking";
        String payload = json.writeValueAsString(new Node(order.get("trackingNo").asText(), "DELIVERED", "校内驿站"));
        var operator = user("logistics").roles("LOGISTICS_OPERATOR");
        mvc.perform(post(path).with(user("customer").roles("CUSTOMER")).with(write())
                .contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isForbidden());
        mvc.perform(post(path).with(operator).with(write()).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest());
        var key = UUID.randomUUID().toString();
        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(post(path).with(operator).header("Idempotency-Key", key).with(write())
                    .contentType(MediaType.APPLICATION_JSON).content(payload))
                    .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("DELIVERED"));
        }
        mvc.perform(get("/orders/{id}/tracking", order.get("id").asLong())
                .with(user("customer").roles("CUSTOMER"))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1)).andExpect(jsonPath("$[0].location").value("校内驿站"));
    }

    record Node(String trackingNo, String status, String location) {
    }
}
