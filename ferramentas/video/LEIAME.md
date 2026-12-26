# Prints, capa e vídeo

Roteiros usados para tirar os prints da demonstração num Chromium sem tela e montar a capa e o vídeo.
Os caminhos de pasta no começo de cada arquivo são os do ambiente onde foram rodados; ajuste antes de usar.

- `abrir.mjs`: abre a demonstração local com as fontes Geist, sem rede externa.
- `fluxo.mjs`: percorre as 5 abas e tira um print de cada uma.
- `video-quadros.mjs`: tira as telas do vídeo e guarda a posição dos botões tocados.
- `video.py`: monta o vídeo (1280x720, sem áudio) com as legendas do roteiro e gera o `.srt`.
- `capa.py`: monta a capa.

Dependências: `npm install @sparticuz/chromium@131 puppeteer-core@23 geist@1`, Python 3 com Pillow e o ffmpeg.
