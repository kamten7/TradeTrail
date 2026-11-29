package com.tradetrail.api.customer.catalog;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;

@Component
class ProductImages {
    private static final Pattern IMAGE_KEY = Pattern.compile("[a-z0-9-]{1,120}\\.jpg");
    private static final int MAX_BYTES = 2 * 1024 * 1024;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private final URI bucket;

    ProductImages(@Value("${tradetrail.product-images-url:http://127.0.0.1:9100/tradetrail-product-images/}")
            String bucketUrl) {
        this.bucket = URI.create(bucketUrl.endsWith("/") ? bucketUrl : bucketUrl + "/");
    }

    ResponseEntity<byte[]> read(String key) {
        // 只代理商品图桶中的 JPEG 对象，避免将数据库值用作任意网络地址。
        if (key == null || !IMAGE_KEY.matcher(key).matches()) {
            return ResponseEntity.notFound().build();
        }
        var request = HttpRequest.newBuilder(bucket.resolve(key)).timeout(Duration.ofSeconds(3)).build();
        try {
            var response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            try (InputStream body = response.body()) {
                if (response.statusCode() == 404 || response.statusCode() == 403) {
                    return ResponseEntity.notFound().build();
                }
                if (response.statusCode() != 200
                        || !"image/jpeg".equalsIgnoreCase(response.headers().firstValue("Content-Type").orElse(""))) {
                    return ResponseEntity.status(HttpStatus.BAD_GATEWAY).build();
                }
                byte[] data = body.readNBytes(MAX_BYTES + 1);
                if (data.length > MAX_BYTES) {
                    return ResponseEntity.status(HttpStatus.BAD_GATEWAY).build();
                }
                return ResponseEntity.ok().cacheControl(CacheControl.maxAge(10, TimeUnit.MINUTES))
                        .contentType(MediaType.IMAGE_JPEG).body(data);
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        } catch (IOException ex) {
            return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE).build();
        }
    }
}
