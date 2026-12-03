package com.tradetrail.persistence;

import org.springframework.boot.autoconfigure.flyway.FlywayMigrationStrategy;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;

@Configuration(proxyBeanMethods = false)
public class FlywaySchemaConfiguration {
    @Bean
    FlywayMigrationStrategy migrateDockerSchema() {
        return flyway -> {
            var config = flyway.getConfiguration();
            var jdbc = new JdbcTemplate(config.getDataSource());
            Boolean needsBaseline = jdbc.queryForObject("""
                    SELECT EXISTS (
                        SELECT 1 FROM information_schema.TABLES
                        WHERE TABLE_SCHEMA = COALESCE(?, DATABASE())
                          AND TABLE_NAME = 'product' AND TABLE_COMMENT = ?
                    ) AND NOT EXISTS (
                        SELECT 1 FROM information_schema.TABLES
                        WHERE TABLE_SCHEMA = COALESCE(?, DATABASE()) AND TABLE_NAME = ?
                    )
                    """, Boolean.class, config.getDefaultSchema(),
                    "TradeTrail Docker schema V" + config.getBaselineVersion(),
                    config.getDefaultSchema(), config.getTable());
            if (Boolean.TRUE.equals(needsBaseline)) {
                flyway.baseline();
            }
            flyway.migrate();
        };
    }
}
