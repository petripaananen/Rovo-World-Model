---
name: self-verification
description: "Suorittaa systemaattisen self verification -tarkistussilmukan Rovo World Model -projektin koodille, Atlassian Forge -konfiguraatiolle ja simulointilogiikalle. Always run before finalizing changes, PRs, deployments, or pre-commit checks."
---

# Rovo World Model – Self Verification Protocol

Tämän skillin tavoitteena on varmistaa, että Rovo World Model -repositorion muutokset täyttävät `GEMINI.md` (Codegeist 2026 Constitution) -invariantit, kääntyvät ilman virheitä ja toimivat luotettavasti Atlassian Forge -ympäristössä ennen tehtävän kuittaamista valmiiksi.

## 1. Toimintaperiaate (Goal-silmukka)

Älä koskaan oleta muutoksen toimivan pelkän koodin lukemisen perusteella. Etene jokaisessa tarkistuksessa kaavalla:

1. **Todenna** nykytila ajamalla pika-ajon tarkistukset ja testit.
2. **Korjaa** havaitut virheet, puuttuvat exportit, tietoturvapuutteet tai dokumentaatioristiriidat suoraan lähdekoodiin.
3. **Varmista uudelleen** ajamalla tarkistus uudestaan viimeisen muokkauksen jälkeen, kunnes kaikki kohdat menevät läpi (`exit 0`).

> **Windows PowerShell -sääntö:** Ketjuta komennot aina muotoon `cmd1; if ($?) { cmd2 }` (älä käytä `&&`-operaattoria).

## 2. Pika-ajo (Ajettavissa oleva tarkistusputki)

Aloita ajamalla paketoitu tarkistusskripti [verify.mjs](./scripts/verify.mjs), käännös, testit ja Forge linteri järjestyksessä:

```powershell
node --import tsx .agents/skills/self-verification/scripts/verify.mjs; if ($?) { npm run build }; if ($?) { npm test }; if ($?) { npx forge lint }
```

Skripti [verify.mjs](./scripts/verify.mjs) todentaa automaattisesti kohdat **A** (manifesti, scope-rajat, handler-exportit, Rovo-rajat ja SKILL.md-frontmatterit), **B** (6 World Model -reunaehtoskenaariota ja simulaation invariantit) ja **C** (tietoturva, CORS, UI-bridge, `app.js`-syntaksi ja `README.md`-testimäärä).

## 3. Tarkistuslista ja hyväksyntäkriteerit

### A. Atlassian Forge, Constitution (`GEMINI.md`), Rovo & MCP

- [ ] **Pakolliset moduulit:** `manifest.yml` sisältää moduulit `jira:projectPage`, `rovo:agent`, `rovo:skill`, `rovo:mcp`, `action` (`simulate-delay-impact`, `analyze-critical-path`, `seed-demo-scenario`), `webtrigger` ja `function`.
- [ ] **Oikeudet (Least-privilege scopes):** `permissions.scopes` sisältää täsmälleen `read:jira-work`, `write:jira-work`, `read:jira-user` ja `storage:app`.
- [ ] **Handler-exportit ja Rovo-rajat:** Kaikki `manifest.yml`-tiedoston `handler`-viittaukset on exportattu `src/index.ts`:stä, jokaisessa toiminnossa on enintään 10 syöteparametria, aloituskehotteet ovat enintään 85 merkkiä, agentin/MCP:n nimi enintään 30 merkkiä, manifestissa ei ole `$`-merkkejä, ja työtilan `SKILL.md`-tiedostoissa on kelvollinen YAML-frontmatter (`name` + `description`).

### B. World Model & Simulointilogiikka

- [ ] **Reunaehdot ilman poikkeuksia:** Simulaatio ja DAG-rakennus ajetaan 0-tiketin, 1-tiketin, 2-tiketin (kaikki Done), 1-TWG-tavoitteen, virheellisten syötteiden (`pert:10-5-2`, `lag:NaN`, `risk:9-0`, negatiiviset estimaatit) sekä 18 solmun Chronos-graafin yli.
- [ ] **Matemaattiset invariantit:** `p50Days <= p85Days <= p95Days <= cvar95Days`, kaikki lukuarvot ovat äärellisiä (`Number.isFinite`), ajo on deterministinen samalla seedillä, ja `timeMachineEpochs`-laskurit summautuvat tarkalleen graafin solmumäärään.
- [ ] **Suojatut what-if-interventiot:** `NaN`/`Infinity`-aikasiirrot ja `__proto__`-avaimet ohitetaan tai rajataan turvallisesti ilman `Object.prototype`-saastumista.

### C. Tietoturva ja Custom UI

- [ ] **Puhtaus ja salaisuudet:** Tuotantokoodissa (`src/` ja `static/ui/src/`, pl. `__tests__/`) ei ole kovakoodattuja avaimia, tunnuksia tai `TODO`/`FIXME`-merkintöjä.
- [ ] **MCP-suojaus (`src/mcp/server.ts`):** Tiukka CORS (ei wildcard-`*`-sallintaa), `crypto.timingSafeEqual`-token-tarkistus sekä `x-pwm-confirm-write` kirjoitusoperaatioille.
- [ ] **Custom UI (`static/ui/`):** `cockpit.ts` käyttää suoraan `@forge/bridge`-kirjastoa ilman vanhentunutta `window.__bridge`-kutsutapaa, ja käännetty `static/ui/build/app.js` jäsentää virheettä.

### D. Käännös, testit, dokumentaatio & kumppaniskillit

- [ ] **Käännös ja linteri:** `npm run build` (`tsc --noEmit` + `static/ui` esbuild) ja `npx forge lint` päättyvät 0 virheellä.
- [ ] **Testit ja dokumentaatio:** `npm test` läpäisee kaikki yksikkö- ja regressiotestit, ja `README.md`:n testimäärä vastaa `src/engine/__tests__/engine.test.ts`-tiedoston todellista `it(...)`-testimäärää.
- [ ] **Kumppaniskillit:** Rovo/MCP-parametrimuutoksissa aja myös `.agents/skills/rovo-mcp-contract-check/SKILL.md` ja ennen commitia tai deployta `.agents/skills/forge-release-gate/SKILL.md`.

## 4. Rinnakkainen tarkistus suuremmissa muutoksissa

Jos tarkistettava muutos koskettaa yhtä aikaa yli kolmea osa-aluetta (esim. `manifest.yml` + simulointimoottori + Custom UI + Rovo/MCP-rajapinta), aja luku- ja skannaustarkistukset rinnakkain (`invoke_subagent` `research`-alagentilla tai rinnakkaisilla lukukomennoilla) ja kokoa tulokset ennen lopullista varmistusajoa.

## 5. Raportointimuoto lopuksi

Esitä varmistuksen päätyttyä tiivis koonti suomeksi:

- **Ajetut tarkistukset:** Mitä komentoja (`verify.mjs`, `npm run build`, `npm test`, `npx forge lint`) suoritettiin.
- **Havaitut ja korjatut puutteet:** Mitä korjattiin tarkistussilmukan aikana (tai *"Ei havaittuja virheitä"*).
- **Tila:** `VERIFIED` (valmis) tai `BLOCKED` (jos jokin estyy ulkoisesta syystä, esim. `forge deploy` -kirjautumisen puuttuessa).
