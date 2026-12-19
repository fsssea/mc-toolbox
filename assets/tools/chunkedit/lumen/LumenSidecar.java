import com.doubao.mctoolbox.lumen.LumenEngine;

/**
 * 灵迹 LumenTrail 桌面端小工具：读一行算一帧。
 * 桌面壳（Windows / Linux）如果本机装了 Java，就用它算光，跟安卓 classes3.dex 里是同一份代码；
 * 没装 Java 就自动退回网页端 JS 那份，两边数值一模一样（已经对数验证过）。
 *
 * 输入：每行 "档位 小时"，例如  vv 9.5
 * 输出：一行 JSON
 */
public class LumenSidecar {
    public static void main(String[] args) throws Exception {
        java.io.BufferedReader in = new java.io.BufferedReader(
                new java.io.InputStreamReader(System.in, "UTF-8"));
        java.io.PrintStream out = new java.io.PrintStream(System.out, true, "UTF-8");
        out.println("{\"ready\":true,\"engine\":\"" + LumenEngine.about() + "\"}");
        String line;
        while ((line = in.readLine()) != null) {
            line = line.trim();
            if (line.isEmpty()) continue;
            if ("bye".equals(line)) break;
            String[] p = line.split("\\s+");
            String preset = p.length > 0 ? p[0] : "vv";
            double hour = 9.5;
            if (p.length > 1) {
                try { hour = Double.parseDouble(p[1]); } catch (Exception e) { }
            }
            out.println(LumenEngine.lightJson(preset, hour));
        }
    }
}
