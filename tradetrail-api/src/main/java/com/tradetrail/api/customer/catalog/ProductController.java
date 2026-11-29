package com.tradetrail.api.customer.catalog;

import com.tradetrail.application.catalog.CatalogService;
import com.tradetrail.domain.catalog.Product;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 公开商品查询仅暴露可售商品信息。
 */
@RestController
public class ProductController {
    private final CatalogService catalog;
    private final ProductImages images;

    public ProductController(CatalogService catalog, ProductImages images) {
        this.catalog = catalog;
        this.images = images;
    }

    @GetMapping("/products")
    public List<Product> list() {
        return catalog.list(false);
    }

    @GetMapping("/products/{id}")
    public Product detail(@PathVariable long id) {
        return catalog.get(id, false);
    }

    @GetMapping("/products/{id}/image")
    public ResponseEntity<byte[]> image(@PathVariable long id) {
        return images.read(catalog.get(id, false).imageKey());
    }
}
