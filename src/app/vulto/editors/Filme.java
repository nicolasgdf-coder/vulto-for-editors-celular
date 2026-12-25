package app.vulto.editors;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;

/** O tocador de vídeo do Android não conhece a cifra do PC. Esta ponte fica só dentro do celular e entrega o vídeo a ele aos pedaços. */
final class Filme {
    private final Pc pc;
    private final String senha = UUID.randomUUID().toString();
    private final ServerSocket porta;

    Filme(Pc pc) throws IOException {
        this.pc = pc;
        porta = new ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"));
        novo(() -> { while (true) try { Socket s = porta.accept(); novo(() -> atender(s)); } catch (IOException x) { return; } });
    }

    private static void novo(Runnable r) { Thread t = new Thread(r); t.setDaemon(true); t.start(); }

    String url() { return "http://127.0.0.1:" + porta.getLocalPort() + "/" + senha; }

    void fechar() { try { porta.close(); } catch (IOException x) { /* já fechada */ } }

    private void atender(Socket s) {
        try (Socket x = s; OutputStream o = x.getOutputStream()) {
            x.setSoTimeout(20000);
            BufferedReader l = new BufferedReader(new InputStreamReader(x.getInputStream(), StandardCharsets.US_ASCII));
            String[] q = String.valueOf(l.readLine()).split(" ");
            String faixa = null;
            for (String h; (h = l.readLine()) != null && !h.isEmpty(); ) if (h.regionMatches(true, 0, "Range:", 0, 6)) faixa = h.substring(6).trim();
            if (q.length < 2 || !q[0].equals("GET") || !q[1].matches("/" + senha + "/arquivo/(pronto|antes)/\\d{1,9}\\.mp4(\\?.*)?")) { o.write("HTTP/1.1 404 Nada\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes()); return; }
            HttpsURLConnection c = pc.arquivo(q[1].substring(senha.length() + 1), faixa);
            try {
                int cod = c.getResponseCode();
                StringBuilder h = new StringBuilder("HTTP/1.1 " + cod + " Ok\r\nConnection: close\r\nCache-Control: no-store\r\n");
                for (String k : new String[] {"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"}) if (c.getHeaderField(k) != null) h.append(k).append(": ").append(c.getHeaderField(k)).append("\r\n");
                o.write(h.append("\r\n").toString().getBytes(StandardCharsets.US_ASCII));
                try (InputStream e = cod < 400 ? c.getInputStream() : c.getErrorStream()) {
                    byte[] b = new byte[1 << 16];
                    for (int n; e != null && (n = e.read(b)) > 0; ) o.write(b, 0, n);
                }
            } finally { c.disconnect(); }
        } catch (IOException | Pc.Recusa x) { /* o tocador pulou para outro ponto ou o PC saiu do ar */ }
    }
}
