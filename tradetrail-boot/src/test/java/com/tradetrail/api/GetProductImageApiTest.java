package com.tradetrail.api;

import org.junit.jupiter.api.Test;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class GetProductImageApiTest extends ApiTestBase {
    @Test
    void reportsMissingImageForPublishedProduct() throws Exception {
        mvc.perform(get("/products/{id}/image", publishedProduct())).andExpect(status().isNotFound());
    }

    @Test
    void hidesUnpublishedProductImage() throws Exception {
        mvc.perform(get("/products/{id}/image", product())).andExpect(status().isNotFound());
    }

    @Test
    void rejectsInvalidProductId() throws Exception {
        mvc.perform(get("/products/invalid/image")).andExpect(status().isBadRequest());
    }
}
