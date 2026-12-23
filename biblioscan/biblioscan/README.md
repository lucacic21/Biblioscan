# BiblioScan

Foto al codice a barre → ISBN → dati del libro (dal tuo archivio, poi Google Books / Open Library) → prezzi su eBay.it → prezzo consigliato e testo dell'annuncio.

Nessun servizio a pagamento: Vercel (gratis), Supabase (gratis), API eBay (gratis), Google Books (gratis).

## 1. Archivio (Supabase)

1. Crea un progetto gratuito su supabase.com.
2. SQL Editor → incolla il contenuto di `supabase/schema.sql` → Run.
3. Project Settings → API: copia **Project URL** e la chiave **service_role** (segreta: va solo su Vercel, mai nella pagina).

## 2. Variabili d'ambiente su Vercel

Project → Settings → Environment Variables:

| Nome | Obbligatoria | Note |
|---|---|---|
| `SUPABASE_URL` | per l'archivio | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | per l'archivio | chiave service_role |
| `ARCHIVE_ADMIN_KEY` | per import/modifica | scegli una password lunga; la inserisci nella scheda Archivio |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | per i prezzi | developer.ebay.com → Application Keys → **Production** |
| `GOOGLE_BOOKS_API_KEY` | consigliata | senza chiave Google può rifiutare le richieste (errore 429) |

Dopo aver cambiato le variabili: Deployments → Redeploy.

## 3. Pubblica

Carica la cartella su GitHub e importala su Vercel (nessun build command), oppure `vercel --prod` dalla cartella.

## Usarla da telefono

- **iPhone:** apri l'indirizzo in Safari → Condividi → *Aggiungi alla schermata Home*. Si apre a schermo intero, come un'app.
- **Android:** apri l'indirizzo in Chrome → comparirà *Installa BiblioScan* (oppure menu ⋮ → *Installa app*).
- Funziona in verticale, con tema chiaro/scuro automatico. Senza rete si apre comunque e mostra la libreria; ricerche e prezzi richiedono internet.
- La fotocamera richiede che il sito sia aperto in HTTPS (lo è su Vercel) e che tu conceda il permesso la prima volta.

## Come si usa

- **Scatta foto**: inquadra il codice a barre sul retro. L'app prova più ingrandimenti e rotazioni e accetta solo ISBN con cifra di controllo corretta.
- Se non lo legge: scrivi ISBN o titolo nella casella.
- Ogni libro trovato viene salvato nell'archivio: la volta dopo risponde da lì.
- **Archivio → Importa**: incolla una lista di ISBN; vengono recuperati e salvati in blocco.

## Costi: tutto gratuito

Nessun servizio a pagamento. Ogni pezzo ha un piano gratuito:

| Servizio | Piano | Cosa sapere |
|---|---|---|
| Vercel | Hobby (gratis) | Uso personale/non commerciale secondo i termini di Vercel. |
| Supabase | Free | **I progetti gratuiti vengono messi in pausa dopo circa 7 giorni senza attività**: dalla dashboard si riattivano con un clic e i dati restano. Il database gratuito ha un limite di spazio (500 MB): per milioni di libri non basta, per migliaia sì. Sul piano gratuito si possono avere al massimo 2 progetti attivi. |
| eBay Browse API | Gratuita | Ha un limite giornaliero di chiamate, ampiamente sufficiente per uso personale. |
| Google Books / Open Library | Gratuiti | La chiave Google è gratuita. |

Non ci sono più OCR, Kimi/Claude o altri servizi di visione: la lettura dell'ISBN avviene nel browser.

## Limiti

- Non esiste un database gratuito completo di tutti gli ISBN: l'archivio si riempie con ciò che cerchi o importi.
- eBay fornisce i prezzi **richiesti** delle inserzioni attive, non i prezzi di vendita.
- Subito.it e Vinted non hanno API pubbliche: l'app apre solo la ricerca già impostata.
- I coefficienti per lo stato del libro sono una stima (Ottimo ×1, Buono ×0,85, Discreto ×0,7).
