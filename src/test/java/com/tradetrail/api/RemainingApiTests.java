package com.tradetrail.api;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * 覆盖其余角色化接口的请求与响应合同。
 */
class GetSessionApiTest extends ApiTestBase {
    @Test
    void returnsCsrfToken() throws Exception {
        mvc.perform(get("/session")).andExpect(status().isOk()).andExpect(jsonPath("$.csrfToken").isNotEmpty());
    }
}

class LogoutSessionApiTest extends ApiTestBase {
    @Test
    void signsOut() throws Exception {
        mvc.perform(post("/session/logout").with(user("customer").roles("CUSTOMER")).with(write()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.result").value("signed_out"));
    }
}

class GetProductApiTest extends ApiTestBase {
    @Test
    void returnsPublishedProduct() throws Exception {
        mvc.perform(get("/products/{id}", publishedProduct()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.published").value(true));
    }
}

class ListAdminProductsApiTest extends ApiTestBase {
    @Test
    void listsDraftsForMerchant() throws Exception {
        product();
        mvc.perform(get("/admin/products").with(user("merchant").roles("MERCHANT_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").exists());
    }
}

class PublishProductApiTest extends ApiTestBase {
    @Test
    void publishesDraft() throws Exception {
        mvc.perform(post("/admin/products/{id}/publish", product()).with(user("merchant").roles("MERCHANT_ADMIN"))
                .with(write())).andExpect(status().isOk()).andExpect(jsonPath("$.published").value(true));
    }
}

class ListOrdersApiTest extends ApiTestBase {
    @Test
    void listsOwnOrders() throws Exception {
        order(publishedProduct(), UUID.randomUUID().toString());
        mvc.perform(get("/orders").with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].customer").value("customer"));
    }
}

class GetOrderApiTest extends ApiTestBase {
    @Test
    void returnsOwnedOrder() throws Exception {
        mvc.perform(get("/orders/{id}", order(publishedProduct(), UUID.randomUUID().toString()))
                .with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_PAYMENT"));
    }
}

class GetPaymentApiTest extends ApiTestBase {
    @Test
    void returnsPaymentState() throws Exception {
        mvc.perform(get("/orders/{id}/payments", paidOrder()).with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.payment.status").value("SUCCEEDED"));
    }
}

class ListAdminOrdersApiTest extends ApiTestBase {
    @Test
    void listsOrdersForMerchant() throws Exception {
        order(publishedProduct(), UUID.randomUUID().toString());
        mvc.perform(get("/admin/orders").with(user("merchant").roles("MERCHANT_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").exists());
    }
}

class GetShipmentApiTest extends ApiTestBase {
    @Test
    void returnsTrackingNumber() throws Exception {
        JsonNode order = shippedOrder();
        mvc.perform(get("/orders/{id}/shipment", order.get("id").asLong()).with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.trackingNo").isNotEmpty());
    }
}

class ListTrackingApiTest extends ApiTestBase {
    @Test
    void returnsEmptyTimelineBeforeFirstPush() throws Exception {
        mvc.perform(get("/orders/{id}/tracking", shippedOrder().get("id").asLong())
                .with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray());
    }
}

class GetAfterSaleApiTest extends ApiTestBase {
    @Test
    void returnsExistingCase() throws Exception {
        long id = paidOrder();
        mvc.perform(post("/orders/{id}/after-sales", id).with(user("customer").roles("CUSTOMER"))
                .with(write())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"reason\":\"破损\"}")).andExpect(status().isOk());
        mvc.perform(get("/orders/{id}/after-sales", id).with(user("customer").roles("CUSTOMER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reason").value("破损"));
    }
}
