# Handoff: offene Punkte

Erstellt nach v3.4.27 (PR #26), Stand jetzt **v3.5.3**. CI läuft seit PR #27/#28 (`CI.md`).

Diese Datei sammelt, was **bewusst nicht** erledigt wurde, und warum – und seit v3.4.28 auch, was davon inzwischen erledigt oder entschieden ist. Was behoben ist, steht in den PR-Beschreibungen und im README. Zeilennummern beziehen sich auf `index.html` zum Zeitpunkt des Schreibens und verschieben sich mit jeder Änderung – im Zweifel nach dem Funktionsnamen suchen.

## Kurzüberblick

| # | Punkt | Art | Stand |
|---|---|---|---|
| 1 | Keine Prüfung mit echter Handykamera | Validierung | **offen** – braucht Geräte |
| 2 | Konstanten und Gewichte unbelegt | Validierung | **offen** – braucht PAR-Meter, ≥ 10 Sitzungen |
| 3 | −2-%-Stufe bei 1/30 s | Messfehler (klein) | **erledigt** (v3.5.0): gestrichen |
| 4 | Schwarzwert nach dem Kalibrieren | Messfehler (klein) | **erledigt** (v3.4.28) |
| 5 | „Manuell“ ist in Chrome nicht wirklich belegt | Fehlklassifikation (gerätabhängig) | **offen** – A17 und A20s befolgen die Befehle nachweislich, eine allgemeine Prüfung fehlt |
| 6 | Manuell-Modus ohne ISO-Steuerung | ungeklärt | gekennzeichnet (v3.4.28); Klärung braucht Gerät |
| 7 | Trainingspunkte sind Einzelbilder | Inkonsistenz | **erledigt** (v3.4.28) |
| 8 | Schwellwerte ohne Datenbasis | Annahmen | **offen** – braucht Daten |
| 9 | Zwei-Punkt-Gerade ist linear | Modellgrenze | **offen** – braucht Daten |
| 10 | Bekannte Grenzen 2–5 im README | Produktentscheidungen | Grenze 2 **erledigt** (v3.4.28); 3–5 offen |
| 11 | Auswertung: Zuordnung alter Punkte | Datenqualität | abgeschlossen – mehr ist aus alten Daten nicht zu holen |
| 12 | Browser-Test liegt nicht im Repo | Werkzeug | **erledigt** (PR #27/#28) |
| 13 | Falsche Zahl im Auto-Modus (Feldfall A20s) | Messfehler (groß) | **erledigt** (v3.4.31): Ursache gefunden, Auto-Modus ist immer Platzhalter |
| 14 | „Effektive FPS“ misst den Bildschirm, nicht die Kamera | Messkette | **offen** – am Gerät bestätigt, Umsetzung fehlt |
| 15 | Belichtungs-Tuning wartet feste Zeiten statt auf ein neues Bild | Start-Robustheit | **umgesetzt** (v3.4.31), nach Protokollen von A17/A20s nachgebessert – Starts mit v3.4.31 sauber, verlorener Befehl trat dabei nicht auf |
| 16 | Diagnose-Protokoll für Kamera-Verhalten | Werkzeug | **erledigt** (v3.4.29–31), erste Aufzeichnungen von A17 und A20s ausgewertet |
| 17 | Wert bei „Signal: Zu dunkel“ sieht aus wie eine Messung | Anzeige | **offen** – Umsetzung |
| 18 | Software-Gain-Regler ohne Nutzen | Produktentscheidung | **offen** |
| 19 | Wert hängt von der Belichtungszeit ab (A17, A20s) | Messfehler (groß) | **umgesetzt** (v3.5.0, bewegtes Handy v3.5.2/3) – Prüfung an A17 und A20s ist der **wichtigste nächste Schritt** |
| 20 | Flacker-Warnung ohne Flackern (A20s, A17) | Fehlalarm | **erledigt** (v3.4.32) – Test an wirklich flackernder Lampe offen |
| 21 | Stehendes Bild, Farblicht, „Unbekannt“, Platzhalter-Zahl, CSV-Angaben | Review | **erledigt** (v3.4.33) – am Gerät noch nicht geprüft |
| 22 | Helligkeitsbereich der Kamera vom Browser falsch gedeutet (A20s, evtl. A17) | Messfehler (groß) | **umgesetzt** (v3.5.0) – Beweis am Gerät offen |

Nebenbei in v3.4.28 behoben: Die Feldbeschriftungen setzten „µmol“ per CSS in Großbuchstaben, daraus wurde „ΜMOL“ – gelesen als mmol, Faktor 1000 beim Eintippen der Referenz.

---

## 1. Keine Prüfung mit echter Handykamera

**Stand:** Alles ist mit dem echten Skript gegen simulierte Kameras (`tests/test_messablauf.js`) und einmal in headless Chromium mit dessen Test-Kamera geprüft. Die Test-Kamera meldet Manuell-Modus und Belichtungszeit, aber keine ISO. Seit dem 24.12.2026 liegen die ersten zwei Aufzeichnungen echter Handys vor (A17 und A20s, v3.4.30, Punkte 5, 13, 15, 19). Mit v3.4.31 folgte am selben Tag je eine weitere (Punkte 15, 19, 20).

**Am dringendsten zu prüfen**, weil v3.4.22–27 dort das Verhalten geändert haben:

- **Android mit manueller Belichtung** (z. B. Galaxy A17, der Feldfall aus den Code-Kommentaren): Erscheint weiterhin „Manuell“? Seit v3.4.26 braucht das einen Beleg (Modus `manual` gemeldet, gemeldete Zeit = angeforderte, oder gemeldete Zeit folgt nachweislich). Der Debug-Trail sollte `(verifyS…)` oder eine Rampe zeigen. Fällt das Gerät jetzt auf `exposure-mode-unconfirmed`, ist die Belegregel zu streng. **Und folgt die Zahl dem Licht?** (dimmen oder Abstand ändern) Das ist der einzige echte Nachweis, siehe Punkt 5.
- **A17 und A20s: erster Start nach dem Öffnen der App.** Er endete mit v3.4.30 auf beiden bei 4 ms mit zu dunklem Bild. Erwartet mit v3.4.31: unter derselben Lampe `tune=40→160` wie beim zweiten Start, im Protokoll zweimal derselbe Befehl 40 hintereinander. Siehe Punkt 15.
- **iPhone (Safari) und Android ohne manuelle Belichtung:** Erwartet ist der Platzhalter-Zustand mit „Gerät lässt im Browser keine feste Belichtung zu“ (Kalibrieren, Trainingspunkte und Schwarzwert gesperrt, kein Neuversuch). Für Safari ist das eine Annahme über die Kamera-Schnittstelle, nicht geprüft.
- **Erster Wert nach dem Einschwingen:** sollte sofort der Messwert sein, kein Hochlaufen.
- **Kalibrieren:** braucht jetzt ~1 s ruhigen Wert (Median über 31 Frames). Prüfen, ob die Sperre „Messwert schwankt noch“ unter echten LED-Lampen mit PWM zu oft greift (Schwelle 20 %, siehe Punkt 8).

**Was festhalten:** Gerätename, Hardware-Modus-Zeile, Debug-Zeile (`Debug: Exposure raw`), Text der Unsicherheitszeile, ob Kalibrieren möglich war. Ein CSV-Export mit ein paar Punkten reicht; die Spalten `belichtungGemeldet`, `isoGemeldet`, `hardwareMode`, `fallbackMode` beantworten die meisten Fragen.

## 2. Konstanten und Gewichte sind nicht gegen Referenzmessungen belegt

**Betrifft:** Skalenkonstante 1284 und die ISO-Stützwerte 1,00/0,95/0,88 (`getDynamicCalibrationConstant`, `isoCalibFactor`), PAR-Kanalgewichte (`calculatePARFromLinear`), Profilfaktoren und nominale Unsicherheiten `u` (`LIGHT_PROFILES`), `U_CAL_CALIBRATED` = 0,05.

**Folge:** Die absolute Skala hängt vollständig an der Nutzer-Kalibrierung. Die angezeigte Unsicherheit (k = 2) beruht auf gesetzten Teilbeiträgen; eine Trefferquote von ~95 % ist nicht belegt. Das README sagt das inzwischen auch so.

**Weg:** Referenzmessungen gegen ein PAR-Meter über mehrere Helligkeiten und Lichtquellen sammeln (Trainingsdaten → CSV) und mit `node tools/auswertung.js export.csv` auswerten. Die Auswertung zählt die Abdeckung der Unsicherheit und vergleicht Korrekturmodelle mit GroupKFold nach Sitzung. **Belastbar ab ~10 Sitzungen**; eine Sitzung = Kamera stoppen, Diffusor neu anlegen, neu starten, 3–5 Punkte bei unterschiedlicher Helligkeit.

**Zur Höhe der Werte (Dezember 2026, Prüfung durch ein zweites KI-Modell, hier nachgerechnet):** Die Konstante 1284 ist nicht hergeleitet. Aus Belichtungsgleichung und ISO-Definition folgt, dass sie passt, wenn das Papier vor der Linse etwa 28 % des Lichts durchlässt. Für 80-g/m²-Papier sind 13–21 % plausibel (Annahme, nicht gemessen); dann zeigte die App bis etwa **2-mal zu wenig** an. Wirkliche Blende und Empfindlichkeit der Kameras sind unbekannt. Kein Beweis und kein Grund, die Konstante ohne Referenzmessung zu ändern.

**Nicht tun:** Konstanten „verbessern“, ohne solche Daten. Jede Änderung verschiebt die Rohwert-Basis und entwertet bestehende Kalibrierungen (siehe Punkt 3 zur Kennzeichnung).

## 3. −2-%-Stufe bei Belichtungen länger als 1/30 s

**Wo:** `getDynamicCalibrationConstant`, `if(exposureTime>1/30) c*=0.98;` (~Zeile 1442).

**Problem:** Dieselbe Art Sprung, die bei der ISO in v3.4.22 entfernt wurde: Bei 1/30 s springt der Messwert um 2 %. Der Faktor selbst ist ein Platzhalter ohne Herkunft. Seit v3.4.31 ist er noch unwichtiger: Gemessen wird nur im Manuell-Modus, und dort bleibt die Belichtung stehen; zwischen zwei Belichtungszeiten hin- und herspringen konnte der Wert nur im Auto-Modus.

**Optionen:**
- (a) Lassen. 2 % liegen unter jeder angezeigten Unsicherheit.
- (b) Glätten (z. B. linear in log₂(t) über eine Oktave). Ändert die Rohwert-Basis für Belichtungen um 1/30 s. Dann `ISO_MODEL` auf 3 setzen (besser umbenennen in ein allgemeines „Rohwert-Modell“), `isoModelShift` um den Belichtungsanteil erweitern und die Altkalibrierungs-Warnung entsprechend erweitern. Seit v3.4.27 speichern Kalibrierpunkte ISO **und** Belichtungszeit (`pt.iso`, `pt.exp`), damit lässt sich ein Punkt exakt umrechnen statt nur kennzeichnen.
- (c) Ganz streichen. Gleiche Folgen wie (b).

**Empfehlung:** (a), bis Referenzdaten zeigen, ob überhaupt ein belichtungsabhängiger Faktor nötig ist. Nur zusammen mit Punkt 2 anfassen.

**Entscheidung (v3.4.28):** (a) – bleibt. Wiedervorlage mit Punkt 2.

**Erledigt (v3.5.0):** (c), gestrichen. Seit die App die Belichtung laufend regelt (Punkt 19), liegt 1/30 s mitten im normalen Bereich; der Sprung wäre bei jeder schwachen Lampe aufgetreten. Die Rohwert-Basis wechselte ohnehin.

## 4. Schwarzwert messen oder löschen nach dem Kalibrieren

**Wo:** `measureBlackLevel`, `resetBlackLevel`; Kalibrierpunkte in `applyCalibration`.

**Problem:** Der Schwarzwert wird von jedem Pixel abgezogen, bevor der Rohwert entsteht. Misst oder löscht man ihn nach dem Kalibrieren, ändert sich die Rohwert-Basis, die Kalibrierung gilt aber unverändert weiter – ohne Hinweis. Der Effekt ist klein bei hellem Licht und wird bei schwachem Licht relevant (Schwarzwert-Grenze 0,02 linear gegen ein Signal von z. B. 0,04).

**Erledigt (v3.4.28):**
- Jeder Kalibrierpunkt speichert den Schwarzwert (`bl`, Y-gewichtet).
- Wird danach ein Schwarzwert gemessen oder gelöscht, kommt eine Meldung. Die Unsicherheitszeile nennt die Verschiebung, sobald sie 1 % übersteigt („· Schwarzwert seit Kalibrierung geändert: −x % (neu kalibrieren)“, `blackLevelShift`, `BL_SHIFT_NOTICE`). Export: `calibSchwarzwertFaktor`.
- Ein zweiter Kalibrierpunkt mit anderem Schwarzwert verwirft den ersten, statt zwei Basen zu mischen (wie beim ISO-Modell).

**Bleibt:** Kalibrierungen von vor v3.4.28 haben keinen gespeicherten Schwarzwert; für sie gibt es nur die Meldung beim Ändern, keine Größenangabe. Die Größe ist eine Näherung über die Y-Helligkeit, nicht kanalweise mit den PAR-Gewichten.

## 5. „Manuell“ ist in Chrome nicht wirklich belegt

**Wo:** `confirmManualExposure`, `rampReactionObserved`, `verifyReactionObserved`, `tuneExposure`.

**Problem:** Als Beleg zählt seit v3.4.24–26 nur die *gemeldete* Belichtungszeit bzw. der gemeldete Modus. In Chrome ist diese Meldung ein Echo des letzten Stellbefehls (Punkt 13). Belegt ist damit, dass der Browser den Befehl angenommen hat, nicht, dass die Kamera ihn befolgt. Eine Kamera, die alle Befehle ignoriert, gilt dort weiter als „Manuell“ und zeigt eine Zahl, die dem Licht nicht folgt. Das ist umfassender als der Fall, für den dieser Punkt ursprünglich stand (Automatik regelt beim Start zufällig in dieselbe Richtung).

**Keine Abfederung:** Bis v3.4.30 stand hier, der Drift-Check fange das beim nächsten Lichtwechsel ab. Das war falsch: Er verglich die gemeldete Zeit mit dem letzten Stellbefehl, in Chrome also einen Wert mit sich selbst. In v3.4.31 ist er entfernt.

**Was wirklich etwas belegt, ist das Bild:** Verdoppelt die App die Belichtung, muss die lineare Bildhelligkeit ungefähr mitgehen, und beim Zurückstellen wieder zurück. Der Verify-Schritt misst das schon (Zusatz `Y` im Trail), wertet es seit v3.4.25 aber bewusst nicht als Beleg: Ein Lichtwechsel im selben Moment genügte, um eine Kamera durchzulassen, die alle Befehle ignoriert. Nötig wäre beides zusammen: gegenläufige Befehle **und** ein Bild, das beiden folgt.

**Warum noch nicht umgesetzt:** Eine strengere Regel kann Handys aus dem Manuell-Modus werfen, die heute richtig messen, etwa wenn das Bild durch Tonkurve, Sättigung oder Verzug weniger reagiert als erwartet. Seit v3.4.31 wäre die Folge hart: nur noch Platzhalter. Die Schwelle lässt sich ohne echte Aufzeichnung nur raten.

**Belegt für A17 und A20s (Protokolle 24.12.2026):** Das Bild folgt den Befehlen in beide Richtungen, „Manuell“ stimmt dort. Von 4 auf 16 ms steigt die 8-Bit-Helligkeit von 16 auf 86 (A17) und von 1,7 auf 52 (A20s), beides viel stärker als nach der sRGB-Kurve erwartet (Punkt 19). Eine Schwelle „ungefähr mitgehen“ hätte also beide Handys zu Unrecht verworfen; verlässlich ist nur die Richtung.

**Weg:** Regel „gegenläufige Befehle, Bild folgt beiden in der Richtung“ festlegen, Verzug nach Punkt 15 beachten und in `tests/test_messablauf.js` mit einer Kamera prüfen, die Befehle nur zum Schein annimmt. Bis dahin hilft der Handtest aus dem README („Bekannte Grenzen“, Punkt 6): Licht ändern, folgt die Zahl?

## 6. Manuell-Modus ohne ISO-Steuerung

**Wo:** `applyHardwareConstraints` (`if(cap.iso) constraints.iso=…`), `exposureStatus`.

**Problem:** Bietet eine Kamera manuelle Belichtungszeit, aber keine ISO-Steuerung an, setzt die App keine ISO. Meldet sie die ISO auch nicht, rechnet die Formel mit dem Startwert (`getSettings()` beim Start, sonst 100). Ob eine Kamera in diesem Zustand die ISO selbst nachregelt, ist **ungeprüft**. Wenn ja, ist der Wert dort ähnlich lichtunabhängig wie im Platzhalter-Zustand; die App behandelt es aber nur als Hinweis („· ISO nicht gemeldet“), Kalibrieren bleibt möglich.

**Weg:** An einem Gerät mit diesem Profil (Test-Kamera von Chromium hat es: Manuell-Modus, keine ISO) mit echtem Licht prüfen, ob der Wert bei halbem Licht auf etwa die Hälfte fällt. Wenn nicht: `exposureStatus` so ändern, dass `!isoReported && !isoControlled` auch im Manuell-Modus als Platzhalter gilt.

**Stand (v3.4.28):** gekennzeichnet, Verhalten unverändert. `applyHardwareConstraints` hält `isoControlled` fest (hat die App die ISO gesetzt?), der Export führt es als `isoGesteuert` (1/0). Die Frage lässt sich damit an Trainingsdaten beantworten: Punkte mit `hardwareMode=manuell`, `isoGemeldet=0`, `isoGesteuert=0` bei mehreren Helligkeiten – folgt `rawPPFDUncalibrated` der Referenz proportional, regelt die Kamera nicht nach. Die Umstellung auf „Platzhalter“ wäre danach eine Zeile in `exposureStatus`; der CI-Browser-Test (Chromium-Test-Kamera hat genau dieses Profil) müsste dann mit angepasst werden.

## 7. Trainingspunkte sind weiterhin Einzelbilder

**Wo:** `saveTrainPoint` übernimmt `lastFrameSnapshot` (den letzten Frame). Kalibrieren nutzt seit v3.4.27 den Median der letzten 31 gültigen Frames (`calibRawMedian`).

**Problem:** Dieselben Gründe, die bei der Kalibrierung zum Median geführt haben (Ausreißer-Frames, Abfrage-Verzug der Belichtung im Software-Modus, PWM-Flackern), gelten für Trainingspunkte. Für die Auswertung ist es weniger kritisch, weil viele Punkte gemittelt werden; ein einzelner falscher Punkt verzerrt aber den Modellvergleich einer kleinen Sitzung.

**Erledigt (v3.4.28):** `saveTrainPoint` nutzt dieselbe Prüfung wie die Kalibrierung (`calibRawCheck`: Fenster voll, Spanne ≤ `CALIB_RAW_MAX_SPREAD`). `rawPPFDUncalibrated` ist der Median, der Einzelframe steht in `rawPPFDFrame`, `rawFenster` (= 31) kennzeichnet den Median; Punkte ohne das Feld sind Einzelbilder. Farbanteile, Güte und Unsicherheit bleiben Werte des letzten Frames. `tools/auswertung.js` liest weiter `rawPPFDUncalibrated` und brauchte keine Änderung.

## 8. Schwellwerte ohne Datenbasis

Alle in v3.4.22–27 neu gesetzt, begründet, aber nicht aus Messdaten abgeleitet:

| Konstante | Wert | Wirkung | Risiko bei falscher Wahl |
|---|---|---|---|
| `AFFINE_GAIN_LIMIT` | 5 | ab hier Unsicherheit „nicht quantifizierbar“ | zu klein: Hinweis erscheint schon weit vor der Null-Zone |
| `CALIB_RAW_WINDOW` | 31 Frames | Fenster für den Kalibrier-Median | zu groß: Kalibrieren fühlt sich träge an |
| `CALIB_RAW_MAX_SPREAD` | 0,20 | Sperre „Messwert schwankt noch“ | zu klein: unter PWM-LEDs nie kalibrierbar |
| `ISO_SHIFT_NOTICE` | 0,005 | ab hier Warnung zur Altkalibrierung | unkritisch |
| `rampReactionObserved` / `verifyReactionObserved` | > 20 % bzw. > 2 Einheiten | Manuell-Beleg | zu groß: quantisierende Treiber gelten nicht als manuell |
| `BL_SHIFT_NOTICE` (v3.4.28) | 0,01 | ab hier Hinweis „Schwarzwert seit Kalibrierung geändert“ | unkritisch |
| `FRAMES_AFTER_COMMAND` (v3.4.31) | 16 Bilder | so viele neue Kamerabilder abwarten, bevor ein Stellbefehl bewertet wird (höchstens 3 s) | zu klein: alte Bilder entscheiden (Punkt 15); zu groß: Start dauert bei wenigen Bildern je Sekunde länger |
| `EXPOSURE_RETRY_WAIT_MS` (v3.4.31) | 2 / 5 / 15 s | Pausen und zugleich Anzahl der automatischen Neuversuche | zu wenige: Platzhalter bleibt, bis man neu startet |
| `EXPOSURE_RETRY_BRIGHT_FRAMES` (v3.4.31) | 30 | so lange muss das Auto-Bild hell genug sein, bevor neu versucht wird | unkritisch |
| `BLACK_HINT_FRAMES` (v3.4.31) | 90 | ab hier Hinweis „Bild ist ganz schwarz“ | unkritisch |
| `FLICKER_MIN_SWINGS` (v3.4.32) | 3 | so viele Hell-dunkel-Wechsel gelten als Flackern | zu klein: Lichtflecke lösen aus; zu groß: wenige Streifen fallen durch |
| `DETECT_MIN_CONF` (v3.4.33) | 0,5 | darunter „Unbekannt“ statt des nächsten Profils | zu groß: echte Lampen gelten als unbekannt; zu klein: falscher Lampenname |
| `UNKNOWN_PROFILE` (v3.4.33) | Faktor 0,0185, u 0,15 | Rechnung bei „Unbekannt“ | aus der Spanne der eigenen Profile hergeleitet (0,76- bis 1,27-fach), nicht gemessen |
| `CAMERA_STALL_MS` / `CAMERA_STALL_SAME_MS` / `CAMERA_STALL_RESUME_MS` (v3.4.33) | 2 s / 1 s / 0,5 s | ohne neues Bild und mit unveränderten Pixeln: „Kamerabild steht“; so lange warten, wenn es weitergeht | zu klein: Messung setzt grundlos aus (größte Lücke in den Protokollen von A17 und A20s: 115 ms); zu groß: alter Wert bleibt länger stehen |

`Q_GATE_HOLD` (0,35) und die Q-Rampen sind älter und im Code ausführlich begründet, aber ebenso nicht gegen Daten geprüft.

**Weg:** Mit Punkt 1 (echte Geräte) prüfen, ob die Sperren im Alltag zu oft greifen. Die Zahlen stehen jeweils an einer Stelle; Tests in `tests/test_pipeline.js` binden manche an die Kommentare (z. B. Q-Gate), die müssen dann mitgeändert werden.

## 9. Zwei-Punkt-Kalibrierung ist eine Gerade

**Stand:** `computeCalib2` legt Steigung und Offset fest. Eine gekrümmte Kennlinie (Tonkurve des Handys, HDR, Sättigung) gleicht das nur zwischen den beiden Punkten näherungsweise aus. Die sRGB-Umkehr ist exakt, garantiert aber keine radiometrisch linearen Pixel. Texte im Dialog, README und Kommentar sagen das seit v3.4.27 korrekt.

**Wenn Daten es zeigen:** `tools/auswertung.js` vergleicht schon ein Modell „Faktor + Helligkeit“ (log-linear). Schlägt es den globalen Faktor belastbar über Sitzungen, wäre eine Mehrpunkt- oder log-lineare Kalibrierung die nächste Stufe. Vorher Punkt 19 lösen: Er beseitigt vermutlich den größten Teil der Krümmung.

## 10. Bekannte Grenzen 2–5 im README

Weiterhin offen, jeweils mit Analyse im README unter „Bekannte Grenzen“:

- **2. Der erste Kalibrierpunkt ist unlöschbar** – **erledigt (v3.4.28):** Der Kalibrier-Dialog listet die Punkte mit Rohwert und Referenz, jeder ist einzeln löschbar (`renderCalibPoints`, `deleteCalibPoint`); der verbleibende wird Punkt 1. Ältere Kalibrierungen ohne einzeln gespeicherte Punkte verweisen auf „Reset“. Ein neuer Punkt ersetzt weiterhin Punkt 2.
- **3. Q kennt keinen Belichtungs-Faktor** – eine Sitzung dauerhaft außerhalb des Zielbands meldet Q = 100 %.
- **4. Zielband prüft nur den Mittelwert** – Übersteuerung kann innerhalb des Bands landen; seit v3.4.14 korrigiert der Manuell-Modus nach ~1,5–3 s selbst. Nächste Stufe wäre, das Band an den Clipping-Anteil zu koppeln.
- **5. Unsicherheits-Boden ±14 %** – Folge von `u_cal` = `u_profile` = 0,05; ändert sich nur mit belastbar kleineren Profil-Unsicherheiten (Punkt 2).

## 11. Auswertung: Zuordnung alter Trainingspunkte

**Wo:** `tools/auswertung.js`, `rohwertBasis`.

**Stand:** Punkte ohne `isoModell` werden über den Zeitstempel zugeordnet. Vor dem ersten Commit von v3.4.22 (`2026-11-09T18:23:09Z`) gilt „alt“ und wird exakt umgerechnet; danach „unklar“, weil v3.4.22–26 schon die neue Kurve hatten, aber noch keine Kennung schrieben. Unklare Punkte im ISO-Band 401–1599 bleiben dem Modellvergleich fern; die Unsicherheits-Zählung nutzt sie weiter.

**Grenzen:** Die Zuordnung hängt an der Uhr des Geräts. Punkte zwischen Commit und Auslieferung (Merge auf `main` um 19:11 UTC) sind in der Praxis alt, zählen aber als unklar – konservativ, kostet nur Punkte. Mehr ist aus den alten Daten nicht herauszuholen.

## 12. Browser-Test liegt nicht im Repo – erledigt

**Erledigt:** `tests/test_browser.js` mit Workflow `.github/workflows/test.yml` (PR #27), Diagnose-Artefakte und Wiederholungsläufe (PR #28). Einzelheiten in `CI.md`. Der folgende Abschnitt ist der ursprüngliche Stand.

**Stand:** Der Lauf in headless Chromium (Playwright, Test-Kamera mit `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`, `permissions:['camera']`, lokaler HTTP-Server für Service Worker) war ein Einmal-Skript außerhalb des Repos. Er hat zwei Fehler gefunden, die die Node-Harnesses nicht sahen (DLI im Platzhalter-Zustand, Halt-Abzeichen verdeckte den Platzhalter).

**Vorschlag:** Als `tests/test_browser.js` aufnehmen, optional wie `test_properties.js` (eigene Abhängigkeit `playwright`, nicht in `test:nodeps`). Den Platzhalter-Fall erzeugt man im Browser, indem man per `addInitScript` `MediaStreamTrack.prototype.getCapabilities/getSettings` um `exposureMode`, `exposureTime`, `iso` kürzt.

## 13. Falsche Zahl im Auto-Modus (Feldfall Samsung A20s) – erledigt (v3.4.31)

**Feldbeobachtung (15.11.2026, v3.4.28, A20s, weiße LED, Handy direkt unter der Lampe):**

| Zeit | Hardware-Modus | Debug-Zeile | Anzeige |
|---|---|---|---|
| 14:31 / 14:32 | Software (exposure-out-of-range) | `tune=40→160→640→2533.57 Y=18.5 →FALLBACK` | **1,1 / 1,0 µmol**, „Sehr niedrig“, kein Hinweis |
| 14:35 (nach Neustart) | Manuell | `tune=40→160 Y=145.7 … clip↓ 16→4.0ms` | **73 µmol**, Signal OK |

Laut Nutzer lag das Handy in beiden Fällen an derselben Stelle. Nach mehrmaligem Aus- und Einschalten ging die App in den Manuell-Modus, danach waren die Werte plausibel. Zum Vergleich: Das A17 zeigte an derselben Lampe ~300, das A20s im Manuell-Modus ~150 – ein Faktor 2 zwischen zwei unkalibrierten Geräten ist normal (Skalenfaktor, den die Kalibrierung pro Kamera auffängt). Faktor ~70 zwischen zwei Starts desselben Geräts ist es nicht.

**Zwei Auffälligkeiten:**
1. **Der Start ist im Hellen an der Belichtung gescheitert.** Die Rampe fuhr 4 → 16 → 64 → 253 ms und das Bild blieb dunkel (Y = 18,5), obwohl unter derselben Lampe beim nächsten Start 16 ms für Y ≈ 146 reichten und auf 4 ms gekürzt werden musste. Die Belichtung kam während dieses Starts nicht im Bild an – entweder hat die Kamera die Befehle (noch) nicht umgesetzt, oder die App hat alte bzw. schwarze Bilder ausgewertet (siehe Punkt 15). **Weiter offen.**
2. **Im Software-Modus rechnete die App mit einer veralteten Belichtungszeit.** Die Unsicherheitszeile zeigte kein „nicht gemeldet“, die Kamera meldete also eine Belichtungszeit. Meldet sie nach dem Rückfall auf Auto weiter die zuletzt manuell gesetzten 253 ms, während die Automatik real nur wenige Millisekunden belichtet, teilt die Formel durch einen ~60-fach zu großen Wert. Die Zahlen passen: 253 ms ÷ 4 ms ≈ 63, 73 µmol ÷ 63 ≈ 1,2 µmol (angezeigt 1,0–1,1).

**Ursache (nachgelesen im Chromium-Quellcode, Versionen zwischen 100 und 162; am 24.12.2026 am A20s bestätigt, dort blieben im Auto-Modus 16 ms gemeldet, während die Bildhelligkeit zwischen 2 und 198 schwankte):** `getSettings()` ist in Chrome kein Live-Wert, anders als dieser Punkt und der Code es bis v3.4.30 annahmen.
- `image_capture.cc`: Die Einstellungen liegen in einem Zwischenspeicher. Aufgefrischt wird er beim Öffnen der Kamera und nach *eigenen* `applyConstraints`-Aufrufen, nicht, während die Automatik regelt.
- `VideoCaptureCamera2.java`: Auf Android kommt der Wert nach dem ersten Stellbefehl aus der letzten *Anforderung*. Eine echte Rückmeldung der Automatik gibt es nur zur allerersten Aufnahme.

Nach dem gescheiterten Start standen dort also weiter 253 ms. Das ist kein Sonderfall des A20s: Im Auto-Modus folgt die Zahl nach diesem Code auf *keinem* Android-Handy mit Chrome dem Licht. Mit einer entsprechend gebauten Kamera (`androidKamera` in `tests/test_messablauf.js`) zeigte v3.4.30 bei 20, 73, 300 und 1200 µmol viermal dieselbe Zahl, ohne Hinweis und kalibrierbar.

**Behoben in v3.4.31:**
- Auto-Modus ist immer Platzhalter (`exposureStatus`), auch wenn der Browser Belichtung und ISO nennt. Die laufende Abfrage ist entfernt.
- Kein Wechsel von Manuell auf Auto mehr während der Messung (`revertToAutoExposure` entfernt). Auslöser waren 90 *exakt* schwarze Bilder. Das hängt vom Gerät ab: Das A20s schaltete am 24.12.2026 um, als das Bild kurz nach einem Screenshot schwarz wurde (laut Nutzer war die Linse nicht verdeckt, vermutlich der Schatten der Hand; Papier vor der Linse). Das A17 blieb trotz rund 17 s Dunkelheit manuell, sein Bild war nie exakt schwarz. Danach zeigte das A20s gut zwei Minuten lang 0,1 bis 22 µmol, gerechnet mit den alten 16 ms und nicht als Platzhalter erkennbar. Der zweite Auslöser, der Drift-Check, konnte in Chrome nie anschlagen.
- Scheitert die Belichtung beim Start, versucht die App es selbst noch einmal, sobald das Bild hell genug ist (`retryManualExposure`, höchstens dreimal).
- Schwarzwert im Auto-Modus gesperrt. `tools/auswertung.js` lässt Auto-Punkte weg.
- Zwei Lücken beim Start geschlossen, die dabei auffielen: Ging die App währenddessen in den Hintergrund, lief der Start weiter und konnte „Manuell“ melden, obwohl Android die Kamera ohne Einstellungen neu geöffnet hatte. Und ein nach 15 s abgebrochener Start, der spät zurückkam, überschrieb die Einstellungen des nächsten.

**Hinfällig:** die hier früher geplanten Plausibilitätsprüfungen der gemeldeten Belichtung. Sie hätten einen Wert geprüft, der über das Bild nichts aussagt.

**Bleibt:**
- **Alte Kalibrierungen aus dem Auto-Modus** sind falsch und wirken im Manuell-Modus weiter. Der Speicher vermerkt den Modus nicht; eine Warnung träfe auch alle richtigen Kalibrierungen. Deshalb steht es nur im README („Bekannte Grenzen“, Punkt 6).
- **Zwei Feldwerte sind damit nicht erklärt**, beide im Manuell-Modus: 0,5 µmol am A17 (Punkt 17) und 7,9 µmol am A20s, wo das A17 laut Nutzer kurz davor 50 gezeigt hatte (ob an genau derselben Stelle, ist nicht festgehalten).

## 14. „Effektive FPS“ misst den Bildschirm, nicht die Kamera

**Erster Beleg (v3.4.29, Diagnose-Protokoll in headless Chromium mit Test-Kamera):** Kamera 20 Bilder/s (`kamerabilder.fps`), Bildschirm-Schleife 60/s (`zustand.fpsBildschirm`). Jedes Kamerabild wird dort also dreimal ausgewertet. **Auf echten Handys bestätigt (24.12.2026):** A17 Kamera 30/s, Bildschirm 60/s; A20s Kamera meist 30/s (zeitweise bis 13/s herunter), Bildschirm 17 bis 58/s.

**Wo:** `processLoop` läuft über `requestAnimationFrame`; `smoothedFps` ist die Bildschirm-Rate. Ob seit dem letzten Durchlauf ein **neues Kamerabild** angekommen ist, prüft die Messschleife nicht (die Belichtungs-Einstellung seit v3.4.31 schon, Punkt 15).

**Folgen:**
- Liefert die Kamera langsamer als der Bildschirm, wird dasselbe Bild mehrfach ausgewertet. Das Einschwingen (`SettleTimer`, 300 „Frames“) zählt Bildschirm-Ticks, und die Glättungsfenster enthalten Duplikate: Median-Vorfilter (5), `TemporalStats` (30), das Kalibrier-Fenster (31, v3.4.27). Bei 60-Hz-Bildschirm und 30-fps-Kamera ist jedes Fenster effektiv halb so lang wie angenommen; `temporalCV` wird durch Duplikate zu klein.
- Der Flicker-Detektor rechnet mit `hardwareSettings.frameRate` (gemeldet), nicht gemessen.

**Korrektur:** `video.requestVideoFrameCallback` (Chrome/Android, Safari ab 15.4) liefert je neuem Kamerabild `presentedFrames` und `mediaTime`. Damit: echte Kamera-Bildrate messen, Duplikate überspringen (nur neue Bilder in Fenster und Zähler), Rückfall auf das heutige Verhalten, wo die Schnittstelle fehlt. `androidKamera({verzug,fps})` in `test_messablauf.js` liefert dafür seit v3.4.31 Kamerabilder im eigenen Takt; der Browser-Test in CI prüft es echt.

## 15. Belichtungs-Tuning wartete feste Zeiten statt auf ein neues Bild – umgesetzt (v3.4.31)

**Problem bis v3.4.30:** `tuneExposure` wartete nach jedem `applyConstraints` 500 ms (dazu bis zu 5 × 200 ms, solange sich nichts änderte) und wertete dann das aktuelle Bild aus. Ob es schon mit der neuen Belichtung entstanden war, prüfte niemand. Setzt ein Gerät Befehle verzögert um, regelt die Rampe anhand alter, dunkler Bilder immer weiter hoch, bis zum Maximum und in `exposure-out-of-range`.

**Umgesetzt:** `waitForFrames` wartet mindestens so lange wie bisher und zusätzlich, bis `FRAMES_AFTER_COMMAND` (16) neue Kamerabilder da sind, längstens 3 s je Befehl (`FRAMES_WAIT_MAX_MS`) und bis zum Ende des Zeitbudgets. Gilt für Rampe, Verify-Schritt und Clip-Stufe. Warum 16: Am A20s war nach 10 neuen Bildern einmal noch das alte Bild da, nach 14 das neue. (Zuerst stand hier 10, abgeleitet aus „normally 8 or less“ in der Android-Dokumentation; das war zu wenig.) Nach dem Verify wartet die App bis zu zweimal nach, wenn sich die Helligkeit nicht geändert hat: `sampleFrameYPwm` nimmt das hellste von drei Bildern, ein altes darunter genügt also, um ein fast schwarzes Bild für gut belichtet zu halten. Browser ohne `requestVideoFrameCallback` warten wie bisher.

**Nachgestellt:** Kamera mit 8 Bildern Verzug und so wenig Licht, dass sie die längste Belichtung (253 ms) braucht. v3.4.30 gibt mit `tune=40→160→640→2533.57 … →FALLBACK` auf, v3.4.31 landet im Manuell-Modus.

**Verlorener erster Belichtungsbefehl (Protokolle A17 und A20s, 24.12.2026, v3.4.30):** Auf beiden Handys stand nach dem Weißabgleich wieder die Zeit der Automatik (10 bzw. 30 ms) statt der befohlenen 4 ms, und das Bild war entsprechend hell. Das passt zu `VideoCaptureCamera2.java`: Eine späte Rückmeldung der Automatik überschreibt den gemerkten Wert, der nächste Befehl baut darauf auf. Die App hielt das helle Bild für ihre 4 ms, der Verify stellte „zurück“ auf 4 ms, und das wirkte dann zum ersten Mal. Ergebnis: `tune=40→100→200(verifySY)` bzw. `40→300→600(verifyS)`, „Manuell“ mit viel zu dunklem Bild. Beim zweiten Start trat es auf keinem der beiden auf.

**Behoben in v3.4.31**, zweifach: `applyHardwareConstraints` vergleicht nach dem Weißabgleich die gemeldete Zeit und sendet den Befehl bei Abweichung noch einmal. Und `tuneExposure` regelt nach einem bestandenen Verify weiter, wenn das Bild außerhalb des Zielbands liegt (höchstens drei Stufen, nur in eine Richtung, im Zeitbudget). In der Simulation klappt der Start mit 0 bis 20 Bildern Verzug; geht auch der wiederholte Befehl verloren, bis 18.

**Protokolle mit v3.4.31 (24.12.2026, A17 und A20s, je ein Start):** Beide `tune=40→160`, „Manuell“, 16 ms, danach über zwei Minuten ohne Ausfall. Die gemeldete Zeit blieb nach dem Weißabgleich bei 4 ms, der erste Befehl ging also **nicht** verloren. Wiederholung und Nachregeln kamen nicht zum Einsatz und sind am Gerät weiter unbestätigt. Nächster Schritt: App je Handy etwa fünfmal ganz schließen und neu starten; weicht die Debug-Zeile einmal von `tune=40→160` ab, Protokoll exportieren.

**Offen, nur am Gerät zu klären:** Behebt das den A20s-Start aus Punkt 13? Das Muster passt, aber dort war es *hell*. Bei kurzen Belichtungen machen 8 Bilder Verzug nur rund 0,3 s aus, und die waren schon vorher abgedeckt. Die Kamera müsste beim Start also deutlich träger gewesen sein. Tritt es wieder auf, greift jetzt der automatische Neuversuch; hilft auch der nicht, ein Protokoll exportieren (Punkt 16).

**Nächste Idee, falls nötig:** beim Neuversuch die Kamera ganz schließen und neu öffnen, statt nur die Belichtung neu einzustellen. Im Feld half beim A20s mehrmaliges Aus- und Einschalten.

## 16. Diagnose-Protokoll für Kamera-Verhalten – erledigt (v3.4.29, ergänzt v3.4.30 und v3.4.31)

**Umgesetzt:** Knopf „🩺 Diagnose exportieren“ (JSON-Datei). `diag()` schreibt in einen Ringpuffer (6000 Einträge, nur im Speicher). Kamera-Befehle werden zentral über eine Hülle um `track.applyConstraints` erfasst (`diagInstrumentTrack`), echte Kamerabilder über `requestVideoFrameCallback` (`startDiagFrameCounter`), der Zustand einmal je Sekunde am Ende von `processLoop`. Eintragstypen: `start`, `stellbefehl`, `gemeldet`, `stellfehler`, `helligkeit`, `ergebnis`, `zustand`, `kamerabilder`, `clipStufe`, `neuversuch`, `schwarzbild`, `stop`, `meldung`, `rec`, `aufnahme` (`rueckfall` gibt es nur in Protokollen aus v3.4.29/30). **Rec** (`recToggle`): 3 Momentaufnahmen im Abstand von 30 s (`REC_SHOTS`, `REC_INTERVAL_MS`) mit allen angezeigten Werten und einem Kamerabild 160 × 120 als JPEG-Data-URL (~2–10 kB), Zähler im Knopf. Tests in `tests/test_messablauf.js` – darunter die für das A20s vermutete Kamera: Das Protokoll zeigt dort die Rampe bis 253 ms bei dunklem Bild, den Rückfall, im Zustand den Widerspruch „gemeldet 253 ms, Bild hell“ und danach den Neuversuch.

**Ergänzt in v3.4.30** (Lücken, die das Review von v3.4.29 gefunden hat):
- `helligkeit` enthält jetzt `bildNr`, `bildAlter_ms`, `neueBilderSeitBefehl` und die im selben Moment `gemeldet`e Belichtung; `stellbefehl` und `gemeldet` tragen ebenfalls `bildNr`. Vorher ließ sich „App wertet alte Bilder aus“ nicht von „Kamera ignoriert den Befehl“ trennen.
- Steht die Kamera länger als 2 s (`DIAG_CAM_STALE_MS`), wird `fpsKamera` `null`, und `bildAlter_ms` wächst. Vorher blieb die letzte Bildrate stehen.
- Bei vollem Puffer (rund 50 min) weichen zuerst `zustand` und `kamerabilder`; Start, Rampe und Rec bleiben.
- Die erste Bildrate nach dem Start war um ein Bild zu hoch (5 statt 4/s).
- Rec nimmt nach 30, 60 und 90 s auf statt sofort.

**Ergänzt in v3.4.31:** `neuversuch` (Nummer, von wie vielen, Grund des vorherigen Scheiterns), `ergebnis.versuch` (0 = Start, 1–3 = Neuversuch), `schwarzbild` (einmal je Dunkelphase).

**`gemeldet` ist kein Live-Wert** (Punkt 13): In Chrome steht dort der letzte eigene Stellbefehl. Stimmen `app` und `gemeldet` überein, sagt das nichts darüber, wie die Kamera wirklich belichtet. Ob sie einen Befehl befolgt, zeigt nur das Bild (`helligkeit.y`).

**So liest man die Rampe:** `neueBilderSeitBefehl` = 0 heißt: Die Helligkeit stammt aus einem Bild von vor dem Befehl (Punkt 15). Der Zähler kann etwa einen Bildschirm-Takt nachlaufen; aussagekräftig ist die 0 daher bei Einträgen, die deutlich nach dem `stellbefehl` liegen (`t` vergleichen) – direkt danach ist sie normal. Ein Wert > 0 bei gleichbleibendem `y` spricht für eine Kamera, die den Befehl ignoriert oder verzögert umsetzt (Punkt 13) – bei 1 bis 2 Bildern ist das noch kein Beleg, weil sie mit der alten Belichtung entstanden sein können. `null` heißt: Der Browser kann keine Kamerabilder zählen.

**Erste Aufzeichnungen (24.12.2026, v3.4.30, A17 und A20s):** ausgewertet in den Punkten 5, 13, 14, 15 und 19. Gleiche Lampe, gleicher Abstand, möglichst gleiche Stelle, 80-g/m²-Papier vor der Linse; bei 16 ms und ISO 100 zeigte das A17 rund 5,3, das A20s rund 2,7 µmol.

**Nächster Schritt (Gerät):** Der Abstandstest ist gemacht (Punkt 19). Als Nächstes das Rohbild prüfen (Punkt 22), dabei einmal die Linse abdecken. Erst hinlegen, dann starten. Außerdem darauf achten:
- **Rampe und Verify:** Nach wie vielen neuen Bildern und wie stark folgt `helligkeit.y` jedem Befehl? Das entscheidet Punkt 15 und liefert die Schwelle für Punkt 5.
- **Auto-Modus** (falls er auftritt): Bleibt `gemeldet.exposureTime` stehen, während sich das Licht ändert? Das würde Punkt 13 am Gerät bestätigen.
- **Kamera-Bildrate** (`fpsKamera`) für Punkt 14.

## 17. Wert bei „Signal: Zu dunkel“ sieht aus wie eine Messung

**Feldbeobachtung (A17, 15.11.2026):** Nach einer Clip-Stufe (`clip↓ 16→4.0ms`) und einer dunkleren Stelle zeigte die App **0,5 µmol**, Abzeichen „Sehr niedrig“, DLI 0,0 – nicht abgedunkelt. Gleichzeitig: Signal „Zu dunkel“, Q 0 %. Der Hinweis „Signal schwach … Kamera neu starten“ kam nur als kurz eingeblendete Meldung.

**Problem:** Unterhalb von `SIGNAL_CRIT_LIN` besteht der Wert fast nur aus Rauschen und Rundung. Bewusst wird dort nicht gehalten (v3.4.7: „Licht aus“ muss gegen 0 laufen) – aber die Anzeige gibt keinen Hinweis, dass die Zahl keine Messung ist. (Ein *ganz schwarzes* Bild meldet die App seit v3.4.31; es geht hier um den Bereich knapp darüber.)

**Korrektur:**
- Bei Signal „Zu dunkel“ die Zahl abdunkeln und im Abzeichen „Signal zu schwach“ zeigen, kein DLI – die Zahl läuft weiter mit (kein Halt).
- Wenn die Ursache eine frühere Clip-Stufe ist: statt „Kamera neu starten“ einen Knopf „Belichtung neu einstellen“ anbieten (bewusst kein automatisches Hochregeln, s. v3.4.16 – Pendelgefahr). Den Ablauf dafür gibt es seit v3.4.31: `retryManualExposure` stellt die Belichtung bei laufender Messung neu ein.

## 18. Software-Gain-Regler ohne Nutzen

**Stand:** Der Regler erscheint nur im Auto-Modus. Dort gibt es seit v3.4.31 nur noch einen Platzhalter, er skaliert also eine Zahl, die nichts bedeutet. Dasselbe gilt für die EV-Korrektur bei Übersteuerung im Auto-Modus (`applyAntiClippingEV`).

**Folgerichtig wäre:** beides entfernen, samt `softwareGainActive` und der zweiten Sperre beim Kalibrieren. Die Spalte `gainMultiplier` im Export bleibt, ältere Punkte tragen dort echte Faktoren. Nicht ungefragt gemacht, weil ein sichtbares Bedienelement verschwindet.

## 19. Wert hängt von der Belichtungszeit ab (A17, A20s)

**Ergänzt (v3.5.3), externes Review zu v3.5.2 (Befund R1), nachgestellt und bestätigt.** Nur Simulation, am Gerät nicht beobachtet. Beide Fehler gab es schon in v3.5.1.

- **Speichern vor dem Feinstellen:** Mit falscher Kennlinie stand der Rohwert etwa 1,5–3 s nach einem Lichtwechsel ruhig, aber falsch da; Kalibrierung und Trainingspunkt nahmen ihn an (A17 13,1 statt 9,2, A20s 9,1 statt 5,6). `feinSperre` lehnt jetzt ab, solange das Bild neben dem Ziel liegt und die Belichtung sich noch ändern lässt (`feinNoetig`, dieselbe Bedingung wie für das Feinstellen). Beurteilt wird der Median aus 7 Bildern, ein Ausreißerbild sperrt also nicht. Höchstens `FEIN_SPERRE_MS`, weil es unter flackerndem Licht nie ruhig genug zum Feinstellen wird. Danach kann dort bei falscher Kennlinie weiterhin ein falscher Wert gespeichert werden.
- **Lauf endet zu früh (im Review nicht enthalten):** Wurde das Handy mitten im Einregeln bewegt, galt die Eingrenzung `dunkler`/`heller` aus dem alten Licht weiter. Der Lauf endete mit „Grenze“ neben dem Ziel und galt als fertig, der Wert blieb 13–14 % zu hoch. Ist die Eingrenzung zu, obwohl das Bild noch nicht passt, wird sie jetzt verworfen.
- **Zufallstest** (90 Bewegungen je Handy, danach alle 0,5 s ein Kalibrierversuch, nicht im Repository): Mindestens 10 % daneben lagen in v3.5.2 109 von 3663 angenommenen Kalibrierungen (3,0 %), jetzt 30 von 3335 (0,9 %). 29 davon entstehen beim Klick eine halbe Sekunde nach dem Lichtwechsel, eine nach einer Sekunde; da sind die neuen Bilder zum Teil noch nicht angekommen.
- **Nicht behoben, nur Beobachtung:** Lässt eine Kamera Belichtungszeiten nur in Stufen von etwa 25 % oder gröber zu, hält die App das für „keine Reaktion“ und sperrt oder stoppt (auch in v3.5.2). Bis 10 % geht es. Für A17 und A20s gibt es in den Protokollen keinen Hinweis darauf.

**Ergänzt (v3.5.2), Review mit bewegtem Handy.** Alles aus der Simulation mit den Kurven beider Handys, am Gerät nicht beobachtet. Zugehörige Tests: Abschnitt „v3.5.2“ in `tests/test_messablauf.js`.

- **Hängende Obergrenze (`regelung.deckel`, seit v3.5.0):** Der Vergleichswert kam aus dem ersten Bild *nach* dem Nachregeln. War das Handy da schon wieder von der Lampe weg, fiel die Grenze nie. Von 48 Bewegungen (näher und zurück) waren 21 danach falsch und 7 gesperrt, jetzt sind alle richtig. Die Grenze fällt, wenn das Ziel ohne Übersteuerung erreicht ist oder das Bild zu dunkel für das alte Licht ist (`pruefeDeckel`).
- **Stopp bei langsam bewegter Hand (seit v3.5.1):** Gestoppt wird nur noch, wenn das Bild trotz anderer Zeit zweimal gleich blieb. Sonst bleibt der Wert gesperrt, die App zeigt „Licht schwankt“ und versucht es weiter (`regelung.schwankt`).
- **Falsche Kennlinie nach Bewegung:** Liegt das Bild `REG_RUHIG_MS` ruhig neben dem Ziel, wird einmal fein nachgestellt; der Endwert hängt dann kaum noch an der Kennlinie. Liegt das Ziel zwischen zwei probierten Zeiten, geht die Regelung nicht mehr darüber hinaus (`dunkler`, `heller`); vorher konnte sie mit einer falschen Kennlinie endlos pendeln. Eine frühere Kennlinie, die nachweislich nicht passt, wird verworfen.
- **Weiteres:** Bei ausgebranntem Bild mindestens Faktor 4 je Schritt. Der Neuversuch nach einem Start im Dunkeln hat keine obere Helligkeitsgrenze mehr (stark farbiges Licht). Bei Flimmern nennt das Abzeichen die Lampe.
- **Zufallstest** (344 Abläufe mit springendem Licht, nicht im Repository): v3.5.1 fiel in 46 auf, darunter dauerhaft falsche Werte und Stopps; v3.5.2 in 19. Davon zeigen 13 nur in den ersten Sekunden nach einem Sprung noch 13–40 % Abweichung, 6 bleiben bei fast völliger Dunkelheit (unter 1 µmol) ohne Wert.
- **Bleibt:** Direkt nach einem Lichtsprung kann der Wert bis zum Feinstellen (rund 5–8 s) danebenliegen. An der Höchstzeit von 100 ms zeigt das A17 weiter zu viel (57 cm +8 %, 80 cm +24 %).

**Ergänzt (v3.5.1, PR #38):** Reagiert das Bild nicht nachweisbar auf einen Stellbefehl (`regelung.unbestaetigt`), bleiben Anzeige, Kalibrierung und Trainingspunkte gesperrt; nach zwei Läufen ohne Beleg (`regelung.ohneBeleg`) stoppt die Messung (seit v3.5.2 nur bei unverändertem Bild, s. oben). Der Schwarzwert bleibt möglich. Fehlt die Kennlinie, weil sich das Licht beim ersten Einstellen geändert hat, lag der Wert bis zu einem Drittel daneben; seit v3.5.2 nur noch bis zum Feinstellen.

**Umgesetzt (v3.5.0), am echten Gerät noch nicht geprüft.** `regleBelichtung` stellt die Belichtung laufend so ein, dass der hellste Farbkanal im Mittel bei 150 liegt (`REG_ZIEL`), und der Wert ergibt sich aus der nötigen Zeit.

- **Wann:** direkt nach dem Start einmal genau (auf 15 % linear), danach, wenn das Bild 1 s außerhalb von etwa 100–200 liegt. Innerhalb davon gleicht die Kennlinie aus. Höchstzeit 100 ms.
- **Kennlinie:** Die Schritte der Regelung liefern Paare aus Zeit und Helligkeit (`kennlinie`). `kurvenFaktor` rechnet den Rohwert damit auf den Wert am Ziel um. Punkte mit Steigung außerhalb 0,5–5 gelten als „Licht hat sich währenddessen geändert“ und werden verworfen. **Schwäche:** Ändert sich das Licht nur mäßig, während geregelt wird, entsteht eine etwas falsche Kennlinie; sie gilt bis zum nächsten Nachregeln (seit v3.5.2 spätestens, wenn das Licht ruhig ist). Nahe am Ziel wirkt sie sich kaum aus.
- **Unsicherheit:** `kennlinieUnsicherheit` (CSV `uKurve`) wächst, je weiter das Bild vom Ziel und von gemessenen Punkten entfernt ist. Schätzung, keine Messung.
- **Rohwert-Basis:** `ISO_MODEL` 3. Ältere Kalibrierungen werden nicht mehr angewendet (nicht umrechenbar) und einmal gemeldet; die Sonderwege für Altbestände (Kalibrierung ohne Lichtprofil, reiner Faktor, ISO-Stufen, altes „Unbekannt“) sind damit entfallen.
- **Simulation:** mit den Kurven von A17 und A20s bleibt Anzeige durch Licht über Faktor 1000 auf etwa 2 % gleich. Das zeigt, dass die Rechnung stimmt, **nicht**, dass echte Handys sich so verhalten: Die Testkamera setzt voraus, dass Zeit und Licht gleich wirken und die Kurve fest ist.
- **Was bleibt:** ein Unterschied zwischen den Geräten (Blende, Empfindlichkeit, Papier, Farbe). Bis v3.5.1 stand hier „fester Faktor je Gerät“. Das ist zweifelhaft: Linearisiert ist Rot bei beiden Handys fast gleich, das A20s sieht aber nur etwa ein Viertel des Grüns und fast kein Blau. Der Unterschied kann also von der Lampenart abhängen, und eine Kalibrierung gälte dann nur dafür. Aus den Aufzeichnungen vom 25.12. gerechnet dürfte Birne 1 bei 25 cm am A17 etwa 7–8 und am A20s etwa 4–5 µmol zeigen. Das ist Sache der Kalibrierung.

**Prüfung am Gerät (Testplan, beide Handys, 80-g/m²-Papier, sonst dunkler Raum):**

1. **Abstand:** Birne 1 bei 25 und 11 cm, bis zur **Mitte** der Birne gemessen, je 15 s warten. Erwartet: etwa das 5-Fache (bis zum Glas gemessen etwa das 4-Fache), A17 etwa 1,7-mal so viel wie A20s. Wer mehr Punkte will: 15, 21 und 30 cm. Ab 57 cm reicht das Licht dieser Birne nicht.
2. **Bewegung (v3.5.2):** 15 s bei 25 cm, 4 s bei 11 cm, zurück auf 25 cm, 15 s warten. Erwartet: derselbe Wert wie am Anfang, kein „Bild dunkel“.
3. **Tageslicht am Fenster,** ohne direkte Sonne, beide Handys direkt nacheinander an derselben Stelle. Ist das Verhältnis A17 zu A20s deutlich anders als unter der Birne, liegt der Unterschied an der Farbe; bleibt es gleich, spricht das für einen festen Gerätefaktor.
4. **Kalibriersperre (v3.5.3):** Handy von 25 auf 20 cm bringen und nach etwa 2 s kalibrieren. Entweder erscheint „noch nicht fertig eingestellt“, oder der Wert ändert sich danach nicht mehr nennenswert. Danach zurücksetzen.
5. Protokoll exportieren: `regelung` (Schritte, `ergebnis`), `bereich`.

Nicht brauchbar sind mehrere Papierlagen zum Bestimmen der Durchlässigkeit: Das Licht wird zwischen den Blättern hin- und hergeworfen.

**Vorgeschichte und Messdaten:**

**Befund (Protokolle 24.12.2026, v3.4.30):** Bei sehr wahrscheinlich gleichem Licht liefert die Formel je nach Belichtungszeit verschiedene Werte: A17 1,2 (4 ms) bis 6,2 µmol (20 ms), A20s 0,13 (4 ms) bis 6,2 µmol (60 ms). Tabelle im README („Bekannte Grenzen“, Punkt 7). Die sRGB-linearisierte Helligkeit müsste proportional zur Zeit wachsen (Exponent 1); gemessen sind es im Mittel 2,0 (A17) und 2,4 (A20s), im Dunkeln steiler, im Hellen flacher.

**Bestätigt mit v3.4.31 (24.12.2026):** Von 4 auf 16 ms (vierfache Zeit) stieg die linearisierte Helligkeit am A17 auf das 18-Fache (Y 16,5 → 88,2), am A20s auf das 52-Fache (2,5 → 56,1). Umgerechnet zeigte dasselbe Licht 1,2 bzw. 5,6 µmol (A17) und 0,23 bzw. 3,1 µmol (A20s).

**Zusätzlich am A20s: fast kein Blau.** Mittlere Farbe der Kontrollbilder (8 Bit, R/G/B) bei derselben Lampe: A20s 99/42/0,7, A17 102/85/68. Beim A20s ist Blau in rund der Hälfte der Pixel exakt 0, in beiden Protokollen. Die Lampe ist laut Nutzer eine gewöhnliche LED-Glühbirne, keine Grow-Lampe. Ist sie warmweiß, enthält sie wenig Blau, und der feste Weißabgleich (5500 K) gleicht das nicht aus; warum das A17 trotzdem Blau sieht, erklärt das nicht. Nicht belegt. Das kann zum halb so hohen Wert des A20s beitragen, und die Lösungsidee unten behebt es nicht: Ein abgeschnittener Kanal ist verloren. Vor dem Umbau prüfen, etwa mit einer Aufnahme bei automatischem Weißabgleich.

**Vermutete Ursache:** Die Kamera legt eine eigene Tonkurve über das Bild, `srgbInverseEOTF` kehrt die falsche Kurve um. Nicht ausgeschlossen: Die wirkliche Belichtung weicht vom Befehl ab. Dass doppelte Zeit wie doppeltes Licht wirkt, ist angenommen und noch nicht mit Licht geprüft.

**Folgen:** Halbes Licht erscheint als etwa ein Viertel. Kalibrierungen gelten nur bei ähnlicher Helligkeit und gleicher Belichtungszeit. Die Feldwerte 0,5 (A17) und 7,9 (A20s) aus Punkt 13 und 17 könnten so entstanden sein, belegt ist es nicht.

**Test ohne Messgerät:** dunkler Raum, Handy fest, mit zwei Lampen starten, Wert notieren; ohne Neustart nur Lampe A, dann nur Lampe B; die Belichtung in der Debug-Zeile muss gleich bleiben. Linear: A + B = beide zusammen. Quadratisch und gleich helle Lampen: nur etwa die Hälfte. Mit einer Lampe geht es gröber über den Abstand (30 → 42 cm, etwa halbes Licht; README, Punkt 7).

**Messreihe je Gerät (8-Bit-Helligkeit geteilt durch die Zeit).** Am A17 ist dieser Quotient fast konstant: 0,78 / 1,03 / 1,04 / 1,00 bei 4 / 10 / 16 / 20 ms (bezogen auf 20 ms). Dort wäre also der unveränderte 8-Bit-Wert näher an „doppelte Zeit, doppelter Wert“ als der über die sRGB-Kurve umgerechnete. Eine Nachrechnung mit den Mitteln aus beiden A17-Protokollen (16,4 / 52,9 / 88,7 / 103) ergibt 0,80 / 1,03 / 1,08 / 1,00; der Unterschied bei 16 ms hängt davon ab, welche Aufnahmen man mittelt, und ändert den Befund nicht. **Am A20s gilt das nicht:** 0,14 / 1,04 / 1,00 / 0,81 bei 4 / 16 / 30 / 60 ms (Helligkeit 1,8 / 53,8 / 97,1 / 156,9, bezogen auf 30 ms). Eine gemeinsame neue Formel für beide Handys gibt das nicht her. Die Werte stehen als zweite Testkamera in `tests/test_messablauf.js` (`KURVEN`).

**Alternative Lösungsidee (ungetestet): Kennlinie pro Gerät.** Die App nimmt bei ruhigem Licht eine Belichtungsreihe auf und leitet daraus die Kurve dieses Handys ab, statt sRGB anzunehmen. Offen ist, ob die Kurve fest ist oder sich mit dem Bildinhalt ändert, ob doppelte Zeit wie doppeltes Licht wirkt, und wie man die drei Farbkanäle behandelt. **Erst nach dem Abstandstest prüfen** (30 → 42 cm, siehe oben): Er zeigt, ob der Befund für Licht genauso gilt wie für die Zeit. Bis dahin bleiben Formel und Kennlinie unverändert, auch in v3.4.33.

**Abstandstest (25.12.2026, v3.4.33, beide Handys):** Zwei LED-Birnen, beide 2700 K und 250 lm: Birne 1 mit Plastikkappe, waagerecht (4 W), Birne 2 mattiertes Glas, senkrecht (2,5 W); 80-g/m²-Papier vor der Linse. Die Zuordnung der Messungen am A20s ist aus der Reihenfolge erschlossen.

| | A17 | A20s | Belichtung A17 / A20s |
|---|---|---|---|
| Birne 1, 25 cm | 5,6 µmol (Y 87) | 3,0 µmol (Y 55) | 16 / 16 ms |
| Birne 1, 11 cm | 28 µmol (Y 95) | 16 µmol (Y 64) | 4 / 4 ms |
| Birne 2, 11 cm | 24 µmol (Y 89) | 22 µmol (Y 162) | 4 / 16 ms |

- **Licht wirkt wie Zeit.** Über die Kurven vom 24.12. umgerechnet ist Birne 1 bei 11 cm 4,5-mal (A17) und 4,8-mal (A20s) so hell wie bei 25 cm; aus dem Abstand erwartet: 4,0 bis 5,2. Die sRGB-Formel ergibt bei gleicher Belichtung (4 ms) das 21-Fache bzw. 74-Fache.
- **Die Handys widersprechen sich nur wegen der Belichtung.** Birne 2 gegen Birne 1: App 0,85 (A17) und 1,34 (A20s), über die Kurven 0,90 und 0,81.
- **Die Belichtung wird nur beim Start gewählt.** Am A20s wurde das Handy zweimal erst nach dem Start in die Messlage geschoben; Birne 2 lief deshalb mit 16 statt 4 ms.
- **Größenordnung ohne Messgerät:** 250 lm rundum gleichmäßig verteilt sind bei 25 cm rund 320 Lux, also etwa 5 bis 6 µmol; bei 11 cm etwa 25 bis 30. Glühbirnen strahlen nicht gleichmäßig, das ist nur ein grober Anhalt (vielleicht ± 50 %). Das A17 liegt darin, das A20s darunter.

**Lösungsidee (ungetestet):** Die Belichtung immer auf dieselbe Bildhelligkeit regeln und den Wert aus der dafür nötigen Belichtungszeit berechnen. Dann spielt die Form der Kurve kaum noch eine Rolle. Voraussetzung ist, dass der Zwei-Lampen-Test den Befund bestätigt und die Belichtungszeit fein genug einstellbar ist (`exposureTime.step` meldet das A20s mit 0,1). Ändert die Rohwert-Basis: Kalibrierungen werden ungültig, Modell-Kennzeichen hochzählen, `tools/auswertung.js` nachziehen (Arbeitshinweise).

---

## 20. Flacker-Warnung ohne Flackern – erledigt (v3.4.32)

**Wo:** `SpatialFlickerDetector.detect`.

**Befund (Protokolle 24.12.2026):** Beide A20s-Protokolle enthalten eine Aufnahme mit „WARNUNG“ bei ruhigem Messwert. Ein Bild galt bis v3.4.31 als periodisch, wenn die Zeilenhelligkeit den Mittelwert mindestens zweimal kreuzt. Das tut auch ein Bild, das nur in der Mitte heller ist als oben und unten: genau zwei Kreuzungen (Zeilen 20 und 86 von 120), Modulation 16 %. Der alte Erkennungscode schlägt auf allen sechs A20s-Bildern und den drei A17-Bildern mit v3.4.30 an, ebenso auf einem künstlichen Bild mit glattem Randabfall. Die A17-Bilder mit v3.4.31 kreuzen nur einmal, dort stand „Stabil“. Bei `pixelStep` 8 pausierte die Prüfung bis v3.4.32, deshalb erschien die Warnung nur zeitweise.

**Folge:** Das Abzeichen zeigt „FLICKER_WARN“ statt der Zone. Der Messwert ändert sich nicht. Ob die Lampe wirklich flackert, sagen die Protokolle nicht.

**Zweiter Fehler, beim Beheben gefunden:** Geprüft wurde nur das Zeilenprofil. Handys lesen den Sensor entlang seiner langen Seite aus; im Hochformat (240 × 320, so liefern es beide Geräte) stehen Flackerstreifen deshalb senkrecht. Zeilenmittel glätten sie weg, echtes Flackern wäre im Hochformat also nicht aufgefallen. Das folgt aus dem Aufbau, an einer flackernden Lampe nachgemessen ist es nicht.

**Behoben (v3.4.32):** Gezählt werden Hell-dunkel-Wechsel, die einzeln über 5 % Modulation liegen; ab drei gilt es als Flackern (`swings`). Ein heller Bereich hat höchstens zwei. Geprüft werden Zeilen und Spalten (`detectFrame`). Alle zwölf Kontrollbilder beider Handys bleiben ohne Warnung, künstliche Streifen werden in beiden Richtungen auch mit Randabfall erkannt. Verworfen: glatten Verlauf per Polynom abziehen, das schlug bei hellen Lichtflecken falsch an.

**Grenzen:** Schwache Streifen und weniger als etwa zwei Streifen im Bild werden nicht sicher erkannt. Zwei getrennte Lichtflecke können weiter wie Streifen aussehen. **Offen:** Test an einer Lampe, die nachweislich flackert.

---

## 21. Review vom Dezember 2026 – erledigt (v3.4.33)

- **Stehendes Kamerabild:** Lieferte die Kamera keine neuen Bilder mehr, blieb der letzte Wert mit Güte 100 % stehen und ließ sich kalibrieren (nachgestellt, auf den Handys bisher nicht beobachtet). Jetzt „–––“ und Sperre. Gemeldet wird nur, wenn der Browser kein neues Bild zählt **und** die Pixel unverändert sind; Browser ohne `requestVideoFrameCallback` erkennen nur einen beendeten oder stummen Track.
- **Farbiges Licht:** Die Belichtung regelte nach der Augenhelligkeit, in der Blau nur 11 % zählt. Unter Blau, Rot und Blurple konnte ein Kanal ausbrennen. Jetzt zählt der hellste Kanal, auch für „Signal“.
- **Flacker-Prüfung bei `pixelStep` 8:** lief nicht. Bloß die Pause zu streichen genügt nicht: Bei Step 8 füllt `analyzeFrame` keine Zeilen- und Spaltensummen, das Profil wäre flach und die Prüfung blind. Zählte man die Spalten dort mit, bliebe jede zweite leer und bekäme den Mittelwert, das ergibt bei Randabfall falsche Streifen. Deshalb einmal pro Sekunde eine eigene Auswertung mit Step 4, nur für diese Prüfung.
- **„Unbekannt“** unter `DETECT_MIN_CONF`, siehe Punkt 8. Alte Auto-Kalibrierungen (ohne `autoModel: 2`) rechnen mit dem nächsten Profil weiter, bis man sie zurücksetzt: Ihr Faktor gehört zu dieser Basis.
- **Platzhalter** zeigt „–––“ statt einer Zahl; **CSV** führt `appVersion`, `diffusor` (Pflicht) und `rechenProfil`.

**Offen:** am Gerät prüfen, vor allem unter Blurple. Ob der Rohwert unter farbigem Licht stimmt, ist damit nicht gesagt (Punkte 2 und 19).

---

## 22. Helligkeitsbereich der Kamera vom Browser falsch gedeutet

**Anlass:** Der Nutzer vermutete einen übersehenen Fehler hinter den niedrigen Werten. Zu Recht.

**Mechanismus (im Quellcode nachgelesen, in Chromium 159 nachgestellt):** Android-Kameras liefern Helligkeit laut Android-Dokumentation im Vollbereich 0–255 (JFIF). Chrome fragt diese Angabe erst ab Android 13 ab. Davor steht fest `dataSpace = 0`, und daraus wird „REC601, begrenzter Bereich“ (16–235; `VideoCaptureCamera2.java`, `ColorSpaceFromADataSpace`). Ältere Chrome-Versionen (geprüft: 100, 131, 140) geben gar keinen Bereich an, was beim Zeichnen ebenso als 16–235 gilt. Der Browser streckt das Bild dann mit (v − 16) · 255/219: aus 16 wird 0, aus 30 wird 16, aus 62 wird 54, erst 113 bleibt 113, ab 235 ist alles 255. **Dunkle Bilder werden also zu dunkel gelesen, und zwar umso stärker, je dunkler sie sind.**

**Belege am A20s (Android 10, also sicher betroffen, sofern die Kamera Vollbereich liefert):**
- Der blaue Kanal ist in dunklen Bildern 0 und in hellen 38. Genau das macht ein Abschneiden unter 16.
- Rechnet man die Streckung zurück, verhalten sich beide Handys gleich: Von 4 auf 16 ms steigt die linearisierte Helligkeit am A17 auf das 8,2-Fache und am A20s auf das 8,3-Fache, statt auf das 18,5- und 67-Fache.

**Umgesetzt (v3.5.0):** `pruefeBereich` entscheidet je Kamera und Browser-Kennung einmal (`ppfd_bereich_v2_…`; bis v3.5.0 `v1`, das konnte auf falsch gelesenen 10-/12-Bit-Bildern beruhen). Meldet der Browser `fullRange: false` (oder nennt Chrome gar nichts, was es genauso zeichnet: nachgemessen in Chromium 159, aus 60 wird 51), genügt ein Bild mit Werten deutlich unter 16; sonst belichtet die App kurz mit der kleinstmöglichen Zeit und liest das Rohbild: nahe 0 → `voll` (die Umrechnungstabelle macht die Streckung rückgängig), um 16 → `begrenzt` (nichts zu tun), alles andere → `unbekannt` (es wird wie bisher gerechnet). Was unter 16 lag, ist verloren und bleibt 0. Bei der Zielhelligkeit 150 macht die Korrektur nur noch wenige Prozent aus; wichtig ist sie bei schwachem Licht an der Höchstzeit und für den Schwarzwert.

**Offen:**
- Ob die Kameras wirklich Vollbereich liefern, zeigt erst das Rohbild. Seit v3.4.34 steht es alle 5 s im Protokoll (`rohbild`): Viele Bildpunkte unter 16 (`unter16`) bei `vollbereich: false` beweisen den Fehler.
- **A17:** Ab Android 13 könnte Chrome den Bereich richtig übernehmen. Die gleiche Kurve wie am A20s spricht dagegen, beweist es aber nicht.
- Auch nach der Korrektur bleibt eine Krümmung (8-fach statt 4-fach): die Tonkurve der Kamera, Punkt 19.

---

## Arbeitshinweise

- **Version hochzählen** an allen Stellen gleichzeitig: `<title>`, Kopfzeile, Feature-Liste (`v… · Exakte`), `sw.js` (`CACHE='ppfd-v…'`), `package.json`, `package-lock.json` (2×). `tests/test_pipeline.js` prüft das. Ohne neuen Cache-Namen aktualisieren installierte PWAs nicht.
- **Reine Funktionen** gehören zwischen `/* ===PURE-PIPELINE-BEGIN=== */` und `…-END`, sonst sieht `test_pipeline.js` sie nicht. Neue Funktionen dort in die Export-Liste oben im Test eintragen.
- **Ablauf prüfen** statt nur Funktionen: `tests/test_messablauf.js` fährt das echte Skript mit simulierter Kamera, Frames und Uhr. Neue Fehler im Zusammenspiel dort als Regressionstest anlegen; gegen den Stand vor dem Fix laufen lassen (`node tests/test_messablauf.js pfad/zu/alter/index.html`), um zu sehen, dass der Test den Fehler wirklich fängt.
- **Rohwert-Basis:** Alles, was `rawPPFDUncalibrated` verändert (Konstanten, ISO-/Belichtungsfaktoren, Schwarzwert, PAR-Gewichte), entwertet gespeicherte Kalibrierungen und mischt Trainingsdaten. Dann das Modell-Kennzeichen (`ISO_MODEL`, CSV `isoModell`) hochzählen und `tools/auswertung.js` nachziehen.
- **Tests:** `npm install` einmalig, dann `npm test` (8 Suites, 474 Tests in v3.5.3). Ohne Abhängigkeiten: `npm run test:nodeps`. Browser: `npx playwright install --with-deps chromium`, dann `npm run test:browser` (lokal mit vorhandenem Chromium: `CHROMIUM_EXECUTABLE_PATH=…`). Beides läuft in der CI (`CI.md`).
- **Test-Attrappe `test_messablauf.js`:** `requestAnimationFrame` ist seit v3.4.28 eine Warteschlange wie im Browser (vorher verdrängte jeder weitere rAF-Aufruf – etwa die Balken-Animation der Schwarzwertmessung – die Messschleife), Elemente haben eine Kindliste (`kinder`). Seit v3.4.31: je Kamerastart ein eigener Track, der nach `stop()` keine Befehle mehr annimmt; `app.sichtbar(false)` schickt die App in den Hintergrund; `app.lauf(s)` lässt Messschleife *und* Uhr laufen (`frames(n)` allein löst keine Timer aus); `androidKamera()` ist eine Kamera nach dem Chrome-Quellcode (`verloren:1` verliert den ersten Belichtungsbefehl wie A17 und A20s; ihre Kennlinie ist sRGB, sagt also nichts über die Genauigkeit; mit `kurve:KURVEN.A17` bzw. `.A20s` folgt sie seit v3.4.33 den gemessenen Kurven aus Punkt 19, mit `farbe:[r,g,b]` liefert sie farbiges Licht, `app.einfrieren(true)` hält ihr Bild an; seit v3.5.0 ahmt `bereich:{streckung:true}` den Bereichsfehler nach, `taub:n=>…` Befehle, die nur scheinbar wirken, und `fleck:true` helle Stellen im Bild). Einzelne Tests: `NUR='Muster' node tests/test_messablauf.js`. Sie ist ein Modell: Ein echtes Handy ersetzt sie nicht.
