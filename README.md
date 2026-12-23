# Legenda Donghua PT-BR

Extensão do Chrome que coloca legenda em português nos donghuas do YouTube, inclusive quando a legenda está gravada na própria imagem do vídeo.

## O que ela faz

1. Usa a legenda em português do YouTube, quando existe.
2. Se ela não existe ou tem um buraco naquele trecho, usa outra legenda do vídeo (de preferência em inglês) traduzida para português.
3. Se não há legenda que sirva, lê o inglês ou o chinês gravado na imagem e mostra a tradução por cima.

A leitura da imagem e a tradução dela acontecem no próprio computador, sem conta nem chave de API.

## Instalar

Precisa do Chrome 138 ou mais novo, no computador.

1. Baixe este repositório (**Code > Download ZIP**) e extraia a pasta.
2. Abra `chrome://extensions` e ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta.
4. Recarregue as abas do YouTube.

O Chrome usa os arquivos da pasta, então não a apague nem a mova.

## Usar

- Liga sozinha em vídeos que parecem donghua.
- O botão **PT**, na barra do vídeo, liga e desliga. A escolha fica salva por canal.
- O ícone da extensão abre as opções: origem da legenda, idioma da imagem, posição e tamanho.

## Limites

- Não transcreve áudio: sem legenda e sem texto na imagem, não há o que traduzir.
- A leitura da imagem atrasa até cerca de um segundo e às vezes erra palavras. Use 720p ou mais.
- A tradução é automática, então nomes e termos de cultivo podem sair estranhos.

## Arquivos

| Arquivo | Função |
|---|---|
| `content.js` | Botão, escolha da legenda, leitura da tela e tradução |
| `page.js` | Conversa com o player do YouTube e detecta buracos nas legendas |
| `detector.js` | Encontra as linhas de legenda na imagem |
| `offscreen.js`, `background.js` | Rodam o leitor de texto (OCR) |
| `popup.html`, `popup.js` | Janela de opções |
| `lib/` | Tesseract.js e os idiomas inglês e chinês |

## Créditos

O leitor de texto é o [Tesseract.js](https://github.com/naptha/tesseract.js), licença Apache 2.0 (veja `lib/LICENSE-tesseract.md`).