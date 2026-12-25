"""Gera o APK sem Android Studio. Uso: python montar.py PASTA_DAS_FERRAMENTAS [--teste]
A pasta tem jdk/, bt/ (build-tools) e plat/ (platform), baixados da Microsoft e do Google."""
import os
import secrets
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

AQUI, F = Path(__file__).resolve().parent, Path(sys.argv[1])
TESTE = "--teste" in sys.argv
jdk, bt, android = next((F / "jdk").iterdir()) / "bin", next((F / "bt").iterdir()), next((F / "plat").iterdir()) / "android.jar"
obra, saida = AQUI / "montado", AQUI / "pronto"
shutil.rmtree(obra, ignore_errors=True)
for p in (obra / "classes", saida):
    p.mkdir(parents=True, exist_ok=True)


def rodar(*c):
    r = subprocess.run([str(x) for x in c], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit(f"{Path(str(c[0])).name} falhou:\n{r.stdout}{r.stderr}")


rodar(bt / "aapt2.exe", "compile", "--dir", AQUI / "res", "-o", obra / "res.zip")
rodar(bt / "aapt2.exe", "link", "-I", android, "--manifest", AQUI / "AndroidManifest.xml", "-A", AQUI / "web", "-o", obra / "base.apk", *(["--debug-mode"] if TESTE else []), obra / "res.zip")
rodar(jdk / "javac.exe", "-encoding", "UTF-8", "-parameters", "-nowarn", "-source", "8", "-target", "8", "-bootclasspath", android, "-classpath", bt / "core-lambda-stubs.jar", "-d", obra / "classes", *(AQUI / "src").rglob("*.java"))
rodar(jdk / "java.exe", "-cp", bt / "lib/d8.jar", "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", android, "--output", obra, *(obra / "classes").rglob("*.class"))
with zipfile.ZipFile(obra / "base.apk", "a", zipfile.ZIP_DEFLATED) as z:
    z.write(obra / "classes.dex", "classes.dex")
rodar(bt / "zipalign.exe", "-f", "4", obra / "base.apk", obra / "certo.apk")
# a mesma assinatura vale para sempre: sem ela, uma versão nova não instala por cima da antiga
chave, senha = AQUI / "assinatura/vulto.p12", AQUI / "assinatura/senha.txt"
if not chave.exists():
    chave.parent.mkdir(exist_ok=True)
    senha.write_text(secrets.token_urlsafe(24), encoding="ascii")
    rodar(jdk / "keytool.exe", "-genkeypair", "-keystore", chave, "-storetype", "PKCS12", "-storepass:file", senha, "-alias", "vulto", "-keyalg", "EC", "-groupname", "secp256r1", "-validity", "20000", "-dname", "CN=Vulto for Editors")
apk = (obra if TESTE else saida) / ("teste.apk" if TESTE else "Vulto for Editors.apk")
rodar(jdk / "java.exe", "-jar", bt / "lib/apksigner.jar", "sign", "--ks", chave, "--ks-pass", f"file:{senha}", "--ks-key-alias", "vulto", "--out", apk, obra / "certo.apk")
rodar(jdk / "java.exe", "-jar", bt / "lib/apksigner.jar", "verify", "--min-sdk-version", "26", apk)
print("pronto", apk, f"{apk.stat().st_size / 1024:.0f} KB")
