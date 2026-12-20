package io.github.rfc12.companion360;

import android.content.Context;
import android.hardware.ConsumerIrManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Emisor de infrarrojos del telefono (los que lo traen: muchos Xiaomi, Redmi, POCO, Huawei y algunos Samsung antiguos).
 * Sirve para encender la Xbox 360 como el mando multimedia: la consola apagada solo escucha el infrarrojo y el boton.
 */
@CapacitorPlugin(name = "IrPower")
public class IrPowerPlugin extends Plugin {
    private ConsumerIrManager ir() {
        return (ConsumerIrManager) getContext().getSystemService(Context.CONSUMER_IR_SERVICE);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        ConsumerIrManager m = null;
        try { m = ir(); } catch (Exception ignored) { }
        boolean has = m != null && m.hasIrEmitter();
        r.put("hasEmitter", has);
        if (has) {
            JSArray ranges = new JSArray();
            try {
                ConsumerIrManager.CarrierFrequencyRange[] fr = m.getCarrierFrequencies();
                if (fr != null) for (ConsumerIrManager.CarrierFrequencyRange f : fr) { JSObject o = new JSObject(); o.put("min", f.getMinFrequency()); o.put("max", f.getMaxFrequency()); ranges.put(o); }
            } catch (Exception ignored) { }
            r.put("frequencies", ranges);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void transmit(PluginCall call) {
        Integer freq = call.getInt("frequency");
        JSArray arr = call.getArray("pattern");
        if (freq == null || arr == null || arr.length() == 0) { call.reject("Faltan la frecuencia o el patron"); return; }
        ConsumerIrManager m = ir();
        if (m == null || !m.hasIrEmitter()) { call.reject("Este telefono no tiene emisor de infrarrojos"); return; }
        try {
            int[] p = new int[arr.length()];
            for (int i = 0; i < p.length; i++) p[i] = arr.getInt(i);
            m.transmit(freq, p);
            call.resolve();
        } catch (Exception e) {
            call.reject("No se pudo enviar el infrarrojo: " + e.getMessage());
        }
    }
}
