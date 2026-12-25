# Vulto for Editors, celular

Aplicativo de Android que acompanha o Vulto for Editors do computador.

## O que faz

- Mostra o andamento dos vídeos e deixa comandar a fila do PC.
- Manda vídeos do celular para o PC.
- Guarda as datas de entrega.

A edição acontece só no computador. O celular se liga direto ao PC por um código, com conexão criptografada, sem conta e sem servidor externo.

## Montar o APK

```
python montar.py PASTA_DAS_FERRAMENTAS_ANDROID
```

A chave de assinatura fica na pasta `assinatura` e não vai para o repositório. Sem a mesma chave, um APK novo não atualiza o que já está instalado.
