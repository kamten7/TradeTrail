package com.tradetrail.api;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class WebPages {
    @GetMapping("/")
    public String home() {
        return "redirect:/customer/";
    }

    @GetMapping("/customer/")
    public String customer() {
        return "forward:/customer/index.html";
    }

    @GetMapping("/merchant/")
    public String merchant() {
        return "forward:/merchant/index.html";
    }

    @GetMapping("/logistics/")
    public String logistics() {
        return "forward:/logistics/index.html";
    }
}
