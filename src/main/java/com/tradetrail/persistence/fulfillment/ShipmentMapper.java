package com.tradetrail.persistence.fulfillment;

import com.tradetrail.domain.fulfillment.Shipment;
import com.tradetrail.domain.fulfillment.ShipmentStore.WorkOrder;
import java.time.LocalDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * 运单摘要的读写入口，按订单保持唯一运单。
 */
public interface ShipmentMapper {
    @Select("""
            SELECT CAST(o.id AS CHAR) AS order_no, o.status AS order_status, o.fulfillment_hold,
                COALESCE(s.tracking_no, o.tracking_no) AS tracking_no, s.status AS shipment_status
            FROM sales_order o LEFT JOIN shipment s ON s.order_id=o.id
            WHERE o.status='AWAITING_SHIPMENT' OR s.order_id IS NOT NULL
            ORDER BY o.id DESC LIMIT 20
            """)
    List<WorkOrder> recentWork();

    @Select("SELECT order_id,carrier,tracking_no,status,progress,last_occurred_at,delivered_at "
            + "FROM shipment WHERE order_id=#{id}")
    Shipment byOrder(long id);

    @Select("SELECT order_id,carrier,tracking_no,status,progress,last_occurred_at,delivered_at "
            + "FROM shipment WHERE tracking_no=#{no}")
    Shipment byTracking(String no);

    @Insert("INSERT INTO shipment(order_id,carrier,tracking_no) VALUES(#{id},'MOCK',#{no})")
    int create(@Param("id") long id, @Param("no") String no);

    @Update("UPDATE shipment SET status=#{status},progress=#{progress},last_occurred_at=#{time},"
            + "delivered_at=CASE WHEN #{delivered} THEN #{time} ELSE delivered_at END WHERE " + "order_id=#{id}")
    int update(@Param("id") long id, @Param("status") String status, @Param("progress") int progress,
            @Param("time") LocalDateTime time, @Param("delivered") boolean delivered);
}
