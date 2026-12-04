package com.tradetrail.api;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tradetrail.application.integration.CommandService;
import com.tradetrail.application.order.OrderService;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfException;
import org.springframework.transaction.PlatformTransactionManager;

/**
 * 演示账号、角色和 CSRF 规则在入口层集中配置。
 */
@Configuration
public class SecurityConfig {
    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, CommandService commands, OrderService orders,
            PlatformTransactionManager transactions, ObjectMapper json) throws Exception {
        return http
                .csrf(csrf -> csrf.csrfTokenRepository(CookieCsrfTokenRepository.withHttpOnlyFalse()))
                .authorizeHttpRequests(
                        auth -> auth.requestMatchers(HttpMethod.GET, "/products", "/products/*", "/session", "/", "/customer/**",
                                "/merchant/**", "/logistics/", "/logistics/index.html", "/logistics/form.js", "/logistics/style.css")
                                .permitAll()
                                .requestMatchers("/logistics/tracking", "/logistics/orders", "/logistics/orders/**")
                                .hasRole("LOGISTICS_OPERATOR")
                                .requestMatchers("/admin/**")
                                .hasRole("MERCHANT_ADMIN")
                                .requestMatchers("/cart/**", "/orders/**", "/mock/checkout/**")
                                .hasRole("CUSTOMER")
                                .anyRequest()
                                .authenticated())
                .exceptionHandling(errors -> errors.authenticationEntryPoint((req, res, e) -> {
                    res.setStatus(401);
                    res.setContentType("application/json;charset=UTF-8");
                    json.writeValue(res.getOutputStream(),
                            ApiErrorHandler.body("UNAUTHENTICATED", "请先登录", "", List.of()));
                }).accessDeniedHandler((req, res, e) -> {
                    res.setStatus(403);
                    res.setContentType("application/json;charset=UTF-8");
                    boolean csrfFailure = e instanceof CsrfException;
                    json.writeValue(res.getOutputStream(),
                            ApiErrorHandler.body(csrfFailure ? "CSRF_INVALID" : "FORBIDDEN",
                                    csrfFailure ? "请求安全校验已失效，请刷新页面后重试。" : "当前账号无权访问此功能。",
                                    "", List.of()));
                }))
                .addFilterAfter(new IdempotencyFilter(commands, orders, transactions, json), AuthorizationFilter.class)
                .requestCache(cache -> cache.disable())
                .formLogin(login -> login.successHandler((req, res, authentication) -> {
                    res.setStatus(200);
                    res.setContentType("application/json;charset=UTF-8");
                    json.writeValue(res.getOutputStream(), Map.of("user", authentication.getName(), "roles",
                            authentication.getAuthorities().stream().map(Object::toString).toList()));
                }).failureHandler((req, res, error) -> {
                    res.setStatus(401);
                    res.setContentType("application/json;charset=UTF-8");
                    json.writeValue(res.getOutputStream(),
                            ApiErrorHandler.body("LOGIN_FAILED", "账号或密码不正确", "", List.of()));
                }))
                .logout(Customizer.withDefaults())
                .build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return PasswordEncoderFactories.createDelegatingPasswordEncoder();
    }

    @Bean
    UserDetailsService users(
            @Value("${tradetrail.accounts.customer-hash}") String customerHash,
            @Value("${tradetrail.accounts.merchant-hash}") String merchantHash,
            @Value("${tradetrail.accounts.logistics-hash}") String logisticsHash) {
        return new InMemoryUserDetailsManager(
                User.withUsername("customer").password(customerHash).roles("CUSTOMER").build(),
                User.withUsername("merchant").password(merchantHash).roles("MERCHANT_ADMIN").build(),
                User.withUsername("logistics").password(logisticsHash).roles("LOGISTICS_OPERATOR").build());
    }
}
