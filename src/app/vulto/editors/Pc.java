package app.vulto.editors;

import android.content.SharedPreferences;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A conversa com o PC: direta, cifrada e só com o PC que a pessoa aprovou. Nenhum site no meio. */
final class Pc {
    static final int PORTA = 8767;

    /** O PC respondeu que não. */
    static final class Recusa extends Exception {
        final int cod;
        Recusa(int cod, String m) { super(m); this.cod = cod; }
    }

    /** Nem chegou a falar com o PC: dá para tentar em outro endereço sem repetir nada. */
    static final class SemPc extends IOException {
        SemPc(Throwable x) { super(x); }
    }

    interface Andou { boolean foi(long feito); }

    private final SharedPreferences p;
    private volatile String base;
    private volatile SSLSocketFactory minha;
    private long varrido = -600000, falhou = -600000;
    private int falhas;
    private String[] pedido; // endereço, id, segredo e identidade do PC enquanto a pessoa aprova

    Pc(SharedPreferences p) { this.p = p; base = p.getString("base", null); }

    boolean conectado() { return p.contains("chave"); }

    void esquecer() { p.edit().clear().apply(); base = null; minha = null; }

    // ---------- identidade ----------
    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x));
        return s.toString();
    }

    private static String sha(byte[] b) {
        try { return hex(MessageDigest.getInstance("SHA-256").digest(b)); } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }

    private static String sha(String t) { return sha(t.getBytes(StandardCharsets.UTF_8)); }

    /** Aceita um único certificado: o do PC aprovado. No primeiro contato (digital nula) só anota quem apareceu. */
    private static SSLSocketFactory confiar(final String digital, final String[] visto) {
        X509TrustManager t = new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] c, String a) throws CertificateException { throw new CertificateException(); }
            @Override public void checkServerTrusted(X509Certificate[] c, String a) throws CertificateException {
                String d = sha(c[0].getEncoded());
                if (digital != null && !digital.equals(d)) throw new CertificateException("não é o PC aprovado");
                if (visto != null) visto[0] = d;
            }
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
        try {
            SSLContext s = SSLContext.getInstance("TLS");
            s.init(null, new TrustManager[] {t}, null);
            return s.getSocketFactory();
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }

    private SSLSocketFactory minha() {
        SSLSocketFactory f = minha;
        if (f == null) minha = f = confiar(p.getString("digital", "nenhum"), null);
        return f;
    }

    // ---------- pedidos ----------
    private static HttpsURLConnection abrir(String onde, String rota, SSLSocketFactory f, String chave, int espera) throws IOException {
        HttpsURLConnection c = (HttpsURLConnection) new URL("https://" + onde + ":" + PORTA + rota).openConnection(Proxy.NO_PROXY);
        c.setSSLSocketFactory(f);
        c.setHostnameVerifier((h, s) -> true); // quem garante a identidade é o certificado, não o endereço
        c.setConnectTimeout(espera);
        c.setReadTimeout(40000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        if (chave != null) c.setRequestProperty("X-Vulto-Aparelho", chave);
        return c;
    }

    private static void ligar(HttpsURLConnection c) throws SemPc {
        try { c.connect(); } catch (IOException x) { c.disconnect(); throw new SemPc(x); }
    }

    private static JSONObject resposta(HttpsURLConnection c) throws IOException, Recusa {
        int cod = c.getResponseCode();
        try (InputStream e = cod < 400 ? c.getInputStream() : c.getErrorStream()) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int n; e != null && (n = e.read(b)) > 0; ) o.write(b, 0, n);
            JSONObject r = new JSONObject(o.toString("UTF-8"));
            if (cod >= 400) throw new Recusa(cod, r.optString("erro", "O PC recusou o pedido."));
            return r;
        } catch (JSONException x) { throw new IOException(x); }
    }

    private static JSONObject falar(String onde, String rota, JSONObject corpo, SSLSocketFactory f, String chave, int espera) throws IOException, Recusa {
        HttpsURLConnection c = abrir(onde, rota, f, chave, espera);
        try {
            byte[] b = corpo == null ? null : corpo.toString().getBytes(StandardCharsets.UTF_8);
            if (b != null) { c.setDoOutput(true); c.setFixedLengthStreamingMode(b.length); c.setRequestProperty("Content-Type", "application/json"); }
            ligar(c);
            if (b != null) try (OutputStream o = c.getOutputStream()) { o.write(b); }
            return resposta(c);
        } finally { c.disconnect(); }
    }

    private interface Fazer<T> { T em(String onde) throws IOException, Recusa; }

    /** Tenta onde o PC estava. Se ele mudou de endereço, procura e tenta de novo uma vez. */
    private <T> T noPc(Fazer<T> f) throws IOException, Recusa {
        String b = base;
        if (b != null) try { return f.em(b); } catch (SemPc x) { /* mudou de endereço ou desligou */ }
        return f.em(achar());
    }

    JSONObject pedir(String rota, JSONObject corpo) throws IOException, Recusa {
        JSONObject r = noPc(b -> falar(b, "/api/" + rota, corpo, minha(), p.getString("chave", null), 2500));
        if (rota.equals("resumo")) p.edit().putString("enderecos", String.valueOf(r.optJSONArray("enderecos"))).putString("pc", r.optString("pc")).apply();
        return r;
    }

    HttpsURLConnection arquivo(String rota, String faixa) throws IOException, Recusa {
        return noPc(b -> {
            HttpsURLConnection c = abrir(b, rota, minha(), p.getString("chave", null), 2500);
            if (faixa != null) c.setRequestProperty("Range", faixa);
            ligar(c);
            return c;
        });
    }

    JSONObject enviar(int cliente, String nome, long tam, InputStream de, Andou andou) throws IOException, Recusa {
        HttpsURLConnection c = noPc(b -> {
            HttpsURLConnection x = abrir(b, "/enviar?cliente=" + cliente + "&nome=" + URLEncoder.encode(nome, "UTF-8"), minha(), p.getString("chave", null), 2500);
            x.setDoOutput(true);
            x.setRequestProperty("Content-Type", "application/octet-stream");
            x.setFixedLengthStreamingMode(tam);
            ligar(x);
            return x;
        });
        try {
            try (OutputStream o = c.getOutputStream()) {
                byte[] b = new byte[1 << 16];
                long feito = 0;
                for (int n; feito < tam && (n = de.read(b, 0, (int) Math.min(b.length, tam - feito))) > 0; ) {
                    o.write(b, 0, n);
                    feito += n;
                    if (!andou.foi(feito)) throw new IOException("cancelado");
                }
            }
            c.setReadTimeout(60000);
            return resposta(c);
        } finally { c.disconnect(); }
    }

    // ---------- achar o PC na rede ----------
    private boolean ele(String onde) {
        try { return falar(onde, "/oi", null, minha(), null, 1500).optInt("vulto") == 1; } catch (Exception x) { return false; }
    }

    /** A pessoa pediu ou voltou ao app: procura já, sem esperar o intervalo. */
    void insistir() { falhas = 0; varrido = falhou = -600000; }

    private synchronized String achar() throws SemPc {
        if (SystemClock.elapsedRealtime() - falhou < 3000) throw new SemPc(null); // outro pedido acabou de procurar: não repete a busca para cada capa
        Set<String> t = new LinkedHashSet<>();
        if (base != null) t.add(base);
        try {
            JSONArray a = new JSONArray(p.getString("enderecos", "[]"));
            for (int i = 0; i < a.length(); i++) t.add(a.getString(i));
        } catch (JSONException x) { /* nenhum guardado */ }
        String b = null;
        for (String e : abertos(t)) if (ele(e)) { b = e; break; }
        if (b == null && SystemClock.elapsedRealtime() - varrido > Math.min(300000, 20000L << Math.min(falhas, 4))) {
            for (String e : abertos(vizinhos())) if (ele(e)) { b = e; break; }
            varrido = SystemClock.elapsedRealtime();
            falhas++; // com o PC desligado, procura cada vez menos, para poupar a bateria
        }
        if (b == null) { falhou = SystemClock.elapsedRealtime(); throw new SemPc(null); }
        falhas = 0;
        base = b;
        p.edit().putString("base", b).apply();
        return b;
    }

    /** Endereços possíveis na rede local. Nunca na rede da operadora. */
    private static Set<String> vizinhos() {
        Set<String> t = new LinkedHashSet<>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String nome = n.getName();
                if (!n.isUp() || !(nome.startsWith("wlan") || nome.startsWith("eth") || nome.startsWith("swlan") || nome.startsWith("ap"))) continue;
                for (InterfaceAddress a : n.getInterfaceAddresses()) {
                    if (!(a.getAddress() instanceof Inet4Address) || !a.getAddress().isSiteLocalAddress()) continue;
                    String eu = a.getAddress().getHostAddress(), rede = eu.substring(0, eu.lastIndexOf('.') + 1);
                    for (int i = 1; i < 255; i++) if (!eu.equals(rede + i)) t.add(rede + i);
                }
            }
        } catch (IOException x) { /* sem rede */ }
        return t;
    }

    private static List<String> abertos(Set<String> onde) {
        List<String> sim = Collections.synchronizedList(new ArrayList<>());
        ExecutorService l = Executors.newFixedThreadPool(Math.max(1, Math.min(64, onde.size())));
        for (String e : onde) l.execute(() -> {
            try (Socket s = new Socket()) { s.connect(new InetSocketAddress(e, PORTA), 900); sim.add(e); } catch (IOException | RuntimeException x) { /* não é ele */ }
        });
        l.shutdown();
        try { l.awaitTermination(8, TimeUnit.SECONDS); } catch (InterruptedException x) { Thread.currentThread().interrupt(); }
        return new ArrayList<>(sim);
    }

    // ---------- conectar pela primeira vez ----------
    JSONObject procurar(String dado) throws JSONException {
        JSONArray a = new JSONArray();
        Set<String> t = dado.isEmpty() ? vizinhos() : Collections.singleton(dado);
        for (String e : abertos(t)) try {
            JSONObject o = falar(e, "/oi", null, confiar(null, null), null, 2500);
            if (o.optInt("vulto") == 1) a.put(new JSONObject().put("endereco", e).put("aceita", o.optBoolean("aceita")));
        } catch (IOException | Recusa x) { /* outro programa */ }
        return new JSONObject().put("achados", a);
    }

    JSONObject parear(String onde, String nome) throws IOException, Recusa, JSONException {
        byte[] s = new byte[32];
        new SecureRandom().nextBytes(s);
        String segredo = hex(s), visto[] = new String[1];
        JSONObject r = falar(onde, "/parear/pedir", new JSONObject().put("nome", nome).put("compromisso", sha(segredo)), confiar(null, visto), null, 4000);
        String id = r.getString("id"), digital = visto[0];
        // daqui em diante só vale quem mostrou esta identidade; o número prova que o PC vê a mesma
        falar(onde, "/parear/mostrar", new JSONObject().put("id", id).put("segredo", segredo), confiar(digital, null), null, 4000);
        pedido = new String[] {onde, id, segredo, digital};
        long n = Long.parseLong(sha(digital + segredo + r.getString("sorteio")).substring(0, 12), 16) % 1000000;
        return new JSONObject().put("numero", String.format(Locale.ROOT, "%06d", n));
    }

    JSONObject esperar() throws IOException, Recusa, JSONException {
        String[] q = pedido;
        if (q == null) throw new Recusa(400, "Toque em Conectar ao PC de novo.");
        JSONObject r = falar(q[0], "/parear/espera", new JSONObject().put("id", q[1]).put("segredo", q[2]), confiar(q[3], null), null, 4000);
        if (r.getString("estado").equals("aceito")) {
            p.edit().clear().putString("chave", r.getString("chave")).putString("digital", q[3]).putString("base", q[0]).putString("enderecos", new JSONArray().put(q[0]).toString()).commit();
            base = q[0];
            minha = null;
            pedido = null;
        }
        return new JSONObject().put("estado", r.getString("estado"));
    }
}
