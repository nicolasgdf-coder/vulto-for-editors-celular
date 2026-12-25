package app.vulto.editors;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.ApplicationInfo;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** A janela do app. As telas moram dentro do APK; daqui para fora só se fala com o PC aprovado. */
public final class Tela extends Activity {
    private static final String CASA = "https://vulto.local/";
    private static final String TRAVA = "default-src 'self'; img-src 'self' data:; media-src http://127.0.0.1:*; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
    private final ExecutorService linhas = Executors.newCachedThreadPool();
    private WebView web;
    private FrameLayout raiz;
    private View cheia;
    private WebChromeClient.CustomViewCallback sairCheia;
    private Pc pc;
    private SharedPreferences guardado;
    private Filme filme;
    private static final int SOLTO = -1; // envio de quando o app foi reaberto: a tela não está esperando por ele
    private int envio, cliente;
    private volatile boolean parar;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        pc = new Pc(getSharedPreferences("pc", MODE_PRIVATE));
        guardado = getSharedPreferences("tela", MODE_PRIVATE);
        if (b != null) cliente = b.getInt("cliente"); // o Android fechou o app enquanto a pessoa escolhia o vídeo
        File[] restos = getCacheDir().listFiles((d, n) -> n.startsWith("envio"));
        if (restos != null) for (File f : restos) f.delete(); // cópias de um envio interrompido
        try { filme = new Filme(pc); } catch (IOException x) { /* sem vídeo, o resto funciona */ }
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true); // só na versão de teste
        web = new WebView(this);
        web.setBackgroundColor(0xFF09090A);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Ponte(), "PC");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return !r.getUrl().toString().startsWith(CASA); }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return servir(r.getUrl()); }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View v, CustomViewCallback c) {
                if (cheia != null) { c.onCustomViewHidden(); return; }
                cheia = v; sairCheia = c;
                raiz.addView(v, new FrameLayout.LayoutParams(-1, -1));
                web.setVisibility(View.GONE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR);
                getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }
            @Override public void onHideCustomView() {
                if (cheia == null) return;
                raiz.removeView(cheia); cheia = null;
                web.setVisibility(View.VISIBLE);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                getWindow().getDecorView().setSystemUiVisibility(0);
                sairCheia.onCustomViewHidden();
            }
        });
        raiz = new FrameLayout(this);
        raiz.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(raiz);
        web.loadUrl(CASA);
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() { super.onResume(); pc.insistir(); web.onResume(); }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); if (envio != 0) b.putInt("cliente", cliente); }

    @Override protected void onDestroy() {
        parar = true;
        if (filme != null) filme.fechar();
        raiz.removeView(web);
        web.destroy();
        linhas.shutdown();
        super.onDestroy();
    }

    @Override public void onBackPressed() {
        if (cheia != null) web.getWebChromeClient().onHideCustomView();
        else web.evaluateJavascript("voltar()", r -> { if (!"true".equals(r)) moveTaskToBack(true); });
    }

    // ---------- o que a tela carrega ----------
    private WebResourceResponse servir(Uri u) {
        if (!u.toString().startsWith(CASA)) return "127.0.0.1".equals(u.getHost()) ? null : nada();
        String c = u.getPath();
        try {
            if (c.startsWith("/arquivo/")) {
                HttpsURLConnection x = pc.arquivo(c, null);
                if (x.getResponseCode() != 200) { x.disconnect(); return nada(); }
                Map<String, String> h = new HashMap<>();
                h.put("Cache-Control", "private, max-age=86400");
                return new WebResourceResponse(x.getContentType().split(";")[0], null, 200, "Ok", h, x.getInputStream());
            }
            String a = c.equals("/") ? "index.html" : c.substring(1), t = a.endsWith(".html") ? "text/html" : a.endsWith(".css") ? "text/css" : "text/javascript";
            return new WebResourceResponse(t, "utf-8", 200, "Ok", Collections.singletonMap("Content-Security-Policy", TRAVA), getAssets().open(a));
        } catch (IOException | Pc.Recusa x) { return nada(); }
    }

    private static WebResourceResponse nada() { return new WebResourceResponse("text/plain", "utf-8", 404, "Nada", Collections.emptyMap(), new ByteArrayInputStream(new byte[0])); }

    // ---------- pedidos da tela ----------
    private interface Trabalho { JSONObject fazer() throws IOException, Pc.Recusa, JSONException; }

    private void responder(int id, int cod, String texto) {
        if (id == SOLTO) { runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("acabouSolto(" + cod + "," + JSONObject.quote(texto) + ")", null); }); return; }
        runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("deVolta(" + id + "," + cod + "," + JSONObject.quote(texto) + ")", null); });
    }

    /** Código 0 quer dizer que o PC não foi alcançado. */
    private void tentar(int id, Trabalho t) {
        linhas.execute(() -> {
            try { responder(id, 200, t.fazer().toString()); }
            catch (Pc.Recusa x) { responder(id, x.cod, x.getMessage()); }
            catch (IOException | JSONException | RuntimeException x) { responder(id, 0, "O PC está desligado, com o Vulto fechado ou em outra rede."); }
        });
    }

    private final class Ponte {
        @JavascriptInterface public boolean conectado() { return pc.conectado(); }
        @JavascriptInterface public String filme() { return filme == null ? "" : filme.url(); }
        @JavascriptInterface public void esquecer() { pc.esquecer(); }
        @JavascriptInterface public String ler(String k) { return guardado.getString(k, "null"); }
        @JavascriptInterface public void guardar(String k, String v) { guardado.edit().putString(k, v).commit(); }
        @JavascriptInterface public void pedir(int id, String rota, String corpo) { tentar(id, () -> pc.pedir(rota, new JSONObject(corpo))); }
        @JavascriptInterface public void procurar(int id, String dado) { tentar(id, () -> pc.procurar(dado.trim())); }
        @JavascriptInterface public void parear(int id, String onde) { tentar(id, () -> pc.parear(onde, nomeDoCelular())); }
        @JavascriptInterface public void esperar(int id) { tentar(id, () -> pc.esperar()); }
        @JavascriptInterface public void insistir() { pc.insistir(); }
        @JavascriptInterface public void pararEnvio() { parar = true; }
        @JavascriptInterface public void enviar(int id, int quem) {
            runOnUiThread(() -> {
                if (envio != 0) { responder(id, 400, "Já há um envio em andamento."); return; }
                envio = id; cliente = quem; parar = false;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), 7);
                } catch (RuntimeException x) { envio = 0; responder(id, 400, "Este celular não abriu a escolha de vídeos."); }
            });
        }
    }

    private String nomeDoCelular() {
        String n = Settings.Global.getString(getContentResolver(), "device_name");
        return n != null && !n.trim().isEmpty() ? n : Build.MANUFACTURER + " " + Build.MODEL;
    }

    // ---------- vídeo do celular para o PC ----------
    @Override protected void onActivityResult(int r, int cod, Intent d) {
        if (r != 7 || cliente == 0) return;
        if (envio == 0) envio = SOLTO;
        int id = envio, quem = cliente;
        List<Uri> us = new ArrayList<>();
        if (cod == RESULT_OK && d != null) {
            ClipData c = d.getClipData();
            if (c != null) for (int i = 0; i < c.getItemCount(); i++) us.add(c.getItemAt(i).getUri());
            else if (d.getData() != null) us.add(d.getData());
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); // o envio não pode parar no meio
        linhas.execute(() -> {
            JSONArray chaves = new JSONArray();
            try {
                for (int i = 0; i < us.size() && !parar; i++) chaves.put(mandar(us.get(i), quem, i + 1, us.size()));
                responder(id, 200, new JSONObject().put("chaves", chaves).toString());
            } catch (Pc.Recusa | IOException | JSONException | RuntimeException x) {
                String m = x instanceof Pc.Recusa ? x.getMessage() : "O envio parou no meio. Confira o Wi-Fi e tente de novo.";
                if (parar) m = "";
                if (parar || chaves.length() > 0) responder(id, 200, "{\"chaves\":" + chaves + ",\"aviso\":" + JSONObject.quote(m) + "}"); // o que já chegou inteiro continua valendo
                else responder(id, x instanceof Pc.Recusa ? ((Pc.Recusa) x).cod : 0, m);
            }
            finally { envio = 0; runOnUiThread(() -> getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)); }
        });
    }

    private String mandar(Uri u, int quem, int n, int de) throws IOException, Pc.Recusa, JSONException {
        String nome = "video.mp4";
        long tam = -1;
        try (Cursor c = getContentResolver().query(u, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                if (!c.isNull(0)) nome = c.getString(0);
                if (!c.isNull(1)) tam = c.getLong(1);
            }
        }
        File copia = null;
        if (tam <= 0) { // alguns apps não dizem o tamanho: copia antes para saber
            copia = File.createTempFile("envio", null, getCacheDir());
            try (InputStream e = getContentResolver().openInputStream(u); OutputStream o = new FileOutputStream(copia)) {
                byte[] b = new byte[1 << 16];
                for (int k; (k = e.read(b)) > 0 && !parar; ) o.write(b, 0, k);
            }
            tam = copia.length();
        }
        final String titulo = nome;
        final long total = tam;
        final long[] ultimo = {0};
        try (InputStream e = copia != null ? new FileInputStream(copia) : getContentResolver().openInputStream(u)) {
            return pc.enviar(quem, titulo, total, e, feito -> {
                long agora = SystemClock.elapsedRealtime();
                if (agora - ultimo[0] > 250 || feito == total) {
                    ultimo[0] = agora;
                    runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript("andou(" + JSONObject.quote(titulo) + "," + 100 * feito / total + "," + n + "," + de + ")", null); });
                }
                return !parar;
            }).optString("chave");
        } finally { if (copia != null) copia.delete(); }
    }
}
