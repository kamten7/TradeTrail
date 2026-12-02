ALTER TABLE tracking_event MODIFY occurred_at TIMESTAMP(6) NOT NULL;
ALTER TABLE shipment MODIFY last_occurred_at TIMESTAMP(6) NULL,
    MODIFY delivered_at TIMESTAMP(6) NULL;
