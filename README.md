# jellyfin-discord-presence

Mostra no seu perfil do Discord o que você está assistindo no Jellyfin, seja no PC ou na TV.

```
Assistindo Breaking Bad
T1 · E3 — Pilot
[pôster]  ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ 12:04 / 47:00
```

- Funciona com filmes e episódios. Mostra título, temporada/episódio e a barra de progresso, sempre como atividade **Assistindo**.
- Um ícone pequeno no canto da capa mostra play ou pausa. Na pausa, a barra some. Quando a reprodução para, a presença é limpa.
- O Discord só é atualizado quando algo muda: título, pausa, seek ou capa. O app manda no máximo uma atualização a cada 15s.
- A capa é o pôster do TMDB (para séries, o pôster da série). Se não houver pôster, usa a imagem padrão.
- Se houver mais de uma sessão sua tocando, mostra a que começou por último.
- Se o Discord ou o Jellyfin estiverem fechados, o app espera e reconecta sozinho.

Roda direto no Windows (fora do Docker) e fala com o Discord desktop pelo IPC local, sem token de usuário.

---

## Guia de configurações externas

Você vai precisar de três coisas: um **app no Discord**, uma **API key do Jellyfin** e, se quiser capas, um **token do TMDB**. Tudo vai para o arquivo `.env`.

```powershell
Copy-Item .env.example .env
```

### 1. Aplicação no Discord → `DISCORD_CLIENT_ID`

O nome da aplicação é o que aparece no seu perfil, então escolha bem.

1. Abra https://discord.com/developers/applications e entre com a sua conta.
2. Clique em **New Application**, dê o nome **Jellyfin**, aceite os termos e clique em **Create**.
3. Em **General Information**, copie o **Application ID** e cole no `.env`:
   ```
   DISCORD_CLIENT_ID=123456789012345678
   ```
4. **Imagem padrão:** vá em **Rich Presence → Art Assets** e clique em **Add Image(s)**.
   - Use uma imagem quadrada de pelo menos 512×512 (por exemplo, o logo do Jellyfin).
   - Dê a ela o nome **`jellyfin`**, exatamente assim, em minúsculas. É o nome que o app procura.
   - Clique em **Save Changes**. O Discord pode levar alguns minutos para começar a mostrar a imagem.
5. **Ícones de play e pausa:** na mesma tela, envie os dois arquivos da pasta [`assets/`](assets) deste projeto, com estes nomes:
   - [`assets/play.png`](assets/play.png) com o nome **`play`**;
   - [`assets/pause.png`](assets/pause.png) com o nome **`pause`**.

   Eles aparecem pequenos, no canto inferior direito da capa: play enquanto toca, pausa quando está pausado.
6. No **Discord desktop**, abra **Configurações de usuário → Privacidade de atividades** e ligue **Compartilhar minha atividade** (o nome exato pode variar um pouco com a versão). Sem isso, ninguém vê a presença.

Não precisa de bot, de OAuth2 nem de "Client Secret".

### 2. API key do Jellyfin → `JELLYFIN_API_KEY`, `JELLYFIN_URL`, `JELLYFIN_USER`

1. Abra o Jellyfin no navegador (http://localhost:8096) com um usuário **administrador**.
2. Vá em **Painel de controle → Avançado → Chaves de API**.
3. Clique em **+** e dê o nome **Discord Presence**. Copie a chave gerada:
   ```
   JELLYFIN_API_KEY=0123456789abcdef0123456789abcdef
   ```
4. Como o Docker Compose publica a porta 8096 no PC, a URL é:
   ```
   JELLYFIN_URL=http://localhost:8096
   ```
5. Em `JELLYFIN_USER`, coloque o **nome do usuário** com que você assiste. Ele aparece em **Painel de controle → Usuários**, e maiúsculas e minúsculas não importam. Só as sessões desse usuário entram na presença.
   ```
   JELLYFIN_USER=alice
   ```

A chave tem acesso de administrador ao servidor. Ela fica só no `.env`, que está no `.gitignore`. Para revogar, é só apagá-la na mesma tela.

### 3. Token do TMDB → `TMDB_TOKEN` (opcional)

Sem o token, a presença usa sempre a imagem padrão `jellyfin`.

1. Crie uma conta em https://www.themoviedb.org/signup e confirme o e-mail.
2. Abra https://www.themoviedb.org/settings/api e peça uma chave do tipo **Developer**. Explique que é para uso pessoal e preencha o formulário. A aprovação é imediata.
3. Na mesma página aparecem duas credenciais. Copie o **API Read Access Token**, aquele bem longo que começa com `eyJ`. **Não** é a "API Key" curta.
   ```
   TMDB_TOKEN=eyJhbGciOiJIUzI1NiJ9....
   ```

As capas dependem de o Jellyfin ter os IDs do TMDB nos itens. O provedor de metadados **TheMovieDb** vem ligado por padrão. Se um título aparecer sem capa, use **Identificar** ou **Atualizar metadados** nele no Jellyfin.

---

## Rodando

Precisa do **Node.js 24** ou mais novo. O TypeScript roda direto, sem build.

```powershell
npm install
```

```powershell
npm start
```

A saída fica assim e só registra quando algo muda:

```
Monitorando o usuário "alice" em http://localhost:8096. Ctrl+C para sair.
20:01:15 [jellyfin] conectado
20:01:15 [capa] ok
20:01:15 [discord] conectado
20:01:15 [presença] Breaking Bad — T1 · E3 — Pilot — Reproduzindo
20:09:45 [presença] Breaking Bad — T1 · E3 — Pilot — Pausado
```

Ao fechar com Ctrl+C, o Discord limpa a presença sozinho.

Testes e checagem de tipos:

```powershell
npm test
```

```powershell
npm run typecheck
```

## Problemas comuns

| Mensagem | O que fazer |
| --- | --- |
| `Faltou X no .env` | Copie o `.env.example` para `.env` e preencha. |
| `Jellyfin recusou a API key (401)` | Confira a chave em Painel → Chaves de API. |
| `fetch failed` / tempo esgotado no Jellyfin | O container está de pé? Teste http://localhost:8096 no navegador. |
| `Discord não está aberto` | Abra o Discord desktop. O app conecta sozinho. |
| `Invalid Client ID` | O `DISCORD_CLIENT_ID` deve ser o **Application ID**, só números. |
| Presença não aparece para os amigos | Ligue "Compartilhar minha atividade" (passo 1.6). |
| Sem ícone de play/pausa no canto | Envie `play` e `pause` da pasta `assets/` (passo 1.5) e espere alguns minutos. |
| Aparece a imagem padrão em vez da capa | Confira o `TMDB_TOKEN` (precisa ser o Read Access Token) e os metadados do item. |
| Imagem padrão em branco | O asset precisa se chamar `jellyfin`. Espere alguns minutos depois de salvar. |

## Estrutura

| Arquivo | Papel |
| --- | --- |
| `src/presence.ts` | Lógica pura: escolhe a sessão, monta a atividade e decide se mudou (é o que os testes cobrem) |
| `src/jellyfin.ts` | `GET /Sessions` e o TMDB id da série (`GET /Items?ids=`) |
| `src/tmdb.ts` | Pôster no TMDB, com cache |
| `src/discord.ts` | Cliente do IPC local do Discord (named pipe `discord-ipc-N`) |
| `src/index.ts` | Lê o `.env`, roda o ciclo de 15s e cuida da reconexão |
