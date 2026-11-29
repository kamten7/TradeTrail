package com.tradetrail.customer;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;

@CapacitorPlugin(name = "RequestKeyStore")
public class RequestKeyStorePlugin extends Plugin {
    private SharedPreferences store() {
        return getContext().getSharedPreferences("tradetrail_request_keys", Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void read(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) {
            call.reject("请求号存储键无效");
            return;
        }
        String value = store().getString(key, null);
        JSObject result = new JSObject();
        result.put("value", value == null ? JSONObject.NULL : value);
        call.resolve(result);
    }

    @PluginMethod
    public void write(PluginCall call) {
        String key = call.getString("key");
        String value = call.getString("value");
        if (!validKey(key) || value == null || value.length() > 256) {
            call.reject("请求号数据无效");
            return;
        }
        // 必须先落盘再发写请求，避免进程突然结束时丢失原请求号。
        finish(call, store().edit().putString(key, value).commit());
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String key = call.getString("key");
        if (!validKey(key)) {
            call.reject("请求号存储键无效");
            return;
        }
        finish(call, store().edit().remove(key).commit());
    }

    private boolean validKey(String key) {
        return key != null && key.length() <= 200
                && (key.startsWith("tradetrail:pending:") || key.startsWith("tradetrail:checkout:"));
    }

    private void finish(PluginCall call, boolean saved) {
        if (saved) {
            call.resolve();
        } else {
            call.reject("无法保存待确认请求，请检查设备存储空间");
        }
    }
}
