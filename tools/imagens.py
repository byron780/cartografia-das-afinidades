"""Baixa as imagens das obras listadas em data/fontes-imagens.json.

Cada entrada: {"id": "<id do artista>", "credito": "<crédito>",
"candidatos": [{"pagina": "<página da obra>", "imagem": "<endereço direto, opcional>"}, ...]}.
Os candidatos são tentados em ordem até um funcionar. Sem "imagem", o script
lê a página e usa a imagem de destaque dela (og:image ou twitter:image).

Saídas:
  img/<id>.jpg                 imagem redimensionada (no máximo 1600 px)
  data/imagens-ok.json         o que o site usa: src, legenda e fonte
  data/imagens-relatorio.json  estado de cada entrada, com o motivo das falhas
"""
import hashlib
import io
import json
import os
import re
import sys
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse

import requests
from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONTES = os.path.join(RAIZ, "data", "fontes-imagens.json")
SAIDA = os.path.join(RAIZ, "data", "imagens-ok.json")
RELATORIO = os.path.join(RAIZ, "data", "imagens-relatorio.json")
PASTA = os.path.join(RAIZ, "img")
LADO = 1600
UA_NAVEGADOR = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 13_6) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/124.0 Safari/537.36")
UA_WIKI = ("CartografiaDeAfinidades/1.0 "
           "(https://github.com/MUSGOSRAIVOSOS/cartografia-das-afinidades)")
ID_OK = re.compile(r"^[a-z0-9-]{1,80}$")


def ua(url):
    host = urlparse(url).hostname or ""
    return UA_WIKI if host.endswith("wikimedia.org") or host.endswith("wikipedia.org") else UA_NAVEGADOR


class Metas(HTMLParser):
    def __init__(self):
        super().__init__()
        self.achados = {}
        self.imgs = []

    def handle_starttag(self, tag, attrs):
        a = {k.lower(): (v or "") for k, v in attrs}
        if tag == "meta":
            chave = (a.get("property") or a.get("name") or "").lower()
            if chave in ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"):
                self.achados.setdefault(chave, a.get("content", "").strip())
        elif tag == "link" and a.get("rel", "").lower() == "image_src":
            self.achados.setdefault("image_src", a.get("href", "").strip())
        elif tag in ("img", "source"):
            cands = [a.get(k, "") for k in ("data-src", "data-lazy-src", "data-original", "src")]
            for k in ("srcset", "data-srcset"):
                if a.get(k):
                    parts = [p.strip().split(" ")[0] for p in a[k].split(",") if p.strip()]
                    if parts:
                        cands.insert(0, parts[-1])
            for c in cands:
                c = c.strip()
                if c and not c.startswith("data:"):
                    self.imgs.append((c, (a.get("alt") or "").lower()))
                    break


RUIDO = re.compile(r"(logo|icon|favicon|sprite|avatar|banner-ad|placeholder|spinner|blank|pixel|badge|emoji|\.svg)", re.I)


def maior_imagem(pagina, html_url, metas):
    vistos, cands = set(), []
    for src, alt in metas.imgs:
        u = urljoin(html_url, src)
        if u in vistos or RUIDO.search(u) or RUIDO.search(alt):
            continue
        vistos.add(u)
        cands.append(u)
    melhor, area = None, 0
    for u in cands[:12]:
        try:
            im = baixar(u, pagina)
        except Exception:
            continue
        a = im.size[0] * im.size[1]
        if min(im.size) >= 300 and a > area:
            melhor, area = (u, im), a
    if not melhor:
        raise ValueError("nenhuma imagem grande o bastante na página")
    return melhor


def commons(busca):
    r = requests.get("https://commons.wikimedia.org/w/api.php", params={
        "action": "query", "format": "json", "generator": "search", "gsrsearch": busca,
        "gsrnamespace": "6", "gsrlimit": "8", "prop": "imageinfo", "iiprop": "url|size|mime",
        "iiurlwidth": "1600"}, headers={"User-Agent": UA_WIKI}, timeout=30)
    r.raise_for_status()
    pags = sorted((r.json().get("query") or {}).get("pages", {}).values(), key=lambda p: p.get("index", 99))
    for p in pags:
        ii = (p.get("imageinfo") or [{}])[0]
        if ii.get("mime") in ("image/jpeg", "image/png") and min(ii.get("width", 0), ii.get("height", 0)) >= 300:
            return ii.get("thumburl") or ii.get("url"), ii.get("descriptionurl")
    raise ValueError("nada encontrado no Wikimedia Commons")


def imagem_da_pagina(pagina):
    r = requests.get(pagina, headers={"User-Agent": ua(pagina), "Accept-Language": "pt-BR,en;q=0.8"},
                     timeout=30)
    r.raise_for_status()
    p = Metas()
    p.feed(r.text[:2_000_000])
    for chave in ("og:image:secure_url", "og:image", "twitter:image", "twitter:image:src", "image_src"):
        v = p.achados.get(chave)
        if v:
            return urljoin(r.url, v), (r.url, p)
    return None, (r.url, p)


def baixar(url, referer):
    h = {"User-Agent": ua(url), "Accept": "image/avif,image/webp,image/*,*/*;q=0.8"}
    if referer:
        h["Referer"] = referer
    r = requests.get(url, headers=h, timeout=60)
    r.raise_for_status()
    if len(r.content) > 40_000_000:
        raise ValueError("arquivo grande demais")
    im = Image.open(io.BytesIO(r.content))
    im.load()
    if im.mode not in ("RGB", "L"):
        fundo = Image.new("RGB", im.size, (255, 255, 255))
        fundo.paste(im.convert("RGBA"), mask=im.convert("RGBA").split()[-1])
        im = fundo
    im = im.convert("RGB")
    if min(im.size) < 200:
        raise ValueError(f"imagem pequena demais ({im.size[0]}x{im.size[1]})")
    im.thumbnail((LADO, LADO))
    return im


def main():
    fontes = json.load(open(FONTES, encoding="utf-8"))
    ok_antigo = json.load(open(SAIDA, encoding="utf-8")) if os.path.exists(SAIDA) else {}
    os.makedirs(PASTA, exist_ok=True)
    ok, rel = {}, {}
    for f in fontes:
        i = f.get("id", "")
        if not ID_OK.match(i):
            continue
        cands = f.get("candidatos") or [{"pagina": f.get("pagina"), "imagem": f.get("imagem")}]
        cands = [c for c in cands if isinstance(c, dict) and (c.get("pagina") or c.get("imagem") or c.get("commons"))]
        chave = hashlib.sha1(json.dumps(cands, sort_keys=True).encode()).hexdigest()[:12]
        destino = os.path.join(PASTA, f"{i}.jpg")
        if f.get("manual"):
            if os.path.exists(destino):
                with Image.open(destino) as im:
                    w, h = im.size
                ok[i] = {"src": f"img/{i}.jpg", "leg": "Imagem: " + (f.get("credito") or "enviada pela curadoria"),
                         "fonte": f.get("fonte", ""), "w": w, "h": h, "manual": True}
                rel[i] = {"estado": "manual"}
            else:
                rel[i] = {"estado": "erro", "falhas": ["imagem manual não encontrada em img/"]}
            continue
        if not cands:
            if os.path.exists(destino):
                os.remove(destino)
            rel[i] = {"estado": "sem-fonte", "nota": f.get("nota", "")}
            continue
        credito = (f.get("credito") or "").strip()
        antigo = ok_antigo.get(i)
        if antigo and antigo.get("chave") == chave and os.path.exists(destino):
            ok[i] = {**antigo, "leg": "Imagem: " + (credito or antigo.get("host", ""))}
            rel[i] = {"estado": "mantida", "url": antigo.get("url")}
            continue
        falhas = []
        for c in cands:
            pagina, direta = c.get("pagina") or "", c.get("imagem") or ""
            try:
                if c.get("commons"):
                    url, pagina = commons(c["commons"])
                    im = baixar(url, None)
                elif direta:
                    url = direta
                    im = baixar(url, pagina)
                else:
                    url, resto = imagem_da_pagina(pagina)
                    im = None
                    if url and not c.get("maior"):
                        try:
                            im = baixar(url, pagina)
                        except Exception:
                            im = None
                    if im is None:
                        url, im = maior_imagem(pagina, resto[0], resto[1])
            except Exception as e:  # tenta o próximo candidato
                falhas.append(f"{c.get('commons') or pagina or direta}: {type(e).__name__}: {e}"[:300])
                continue
            im.save(destino, "JPEG", quality=82, optimize=True, progressive=True)
            host = (urlparse(pagina or direta).hostname or "").removeprefix("www.")
            ok[i] = {"src": f"img/{i}.jpg", "leg": "Imagem: " + (credito or host), "host": host,
                     "fonte": pagina or direta,
                     "w": im.size[0], "h": im.size[1], "url": url, "chave": chave}
            rel[i] = {"estado": "ok", "url": url, "pagina": pagina,
                      "tamanho": f"{im.size[0]}x{im.size[1]}", "falhas_antes": falhas}
            print(f"ok     {i}  {url}")
            break
        else:
            rel[i] = {"estado": "erro", "falhas": falhas}
            if os.path.exists(destino):
                os.remove(destino)
            print(f"ERRO   {i}  {falhas}", file=sys.stderr)
    ids = {f.get("id") for f in fontes}
    for nome in os.listdir(PASTA):
        if nome.endswith(".jpg") and nome[:-4] not in ids:
            os.remove(os.path.join(PASTA, nome))
    json.dump(ok, open(SAIDA, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    json.dump(rel, open(RELATORIO, "w", encoding="utf-8"), ensure_ascii=False, indent=1, sort_keys=True)
    n_ok = sum(1 for v in rel.values() if v["estado"] in ("ok", "mantida"))
    print(f"\n{n_ok} de {len(rel)} imagens prontas")


if __name__ == "__main__":
    main()
