# Hikvision AX PRO

## Überblick

Diese Integration verbindet Gladys mit einer kabellosen Alarmzentrale **Hikvision AX PRO** (und dem
AX Hub) **in deinem lokalen Netzwerk**, über die ISAPI-Schnittstelle der Zentrale, die auch ihre
Weboberfläche nutzt. Keine Cloud, kein Hik-Connect-Konto: Gladys spricht direkt mit der Zentrale.

Du bekommst:

- ein Gerät pro **Bereich** der Zentrale (sein Modus, der laufende Alarm);
- ein Gerät pro **Zone** (was ihr Melder sieht, seine Batterie, sein Funksignal, sein
  Sabotageschutz …);
- Szenen-Auslöser, wenn ein Bereich in Alarm geht oder den Modus wechselt, eine Szenen-Aktion zum
  Scharf- und Unscharfschalten und ein Dashboard-Widget.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration wurde anhand des Codes und der
> veröffentlichten Antworten der Home-Assistant-Integration `hikaxpro_hacs` geschrieben und gegen eine
> nachgebildete Zentrale getestet. Melde, was funktioniert und was nicht, in den
> [Issues](https://github.com/guim31/gladys-hikvision-ax-pro/issues). Diese Integration ist nicht mit
> Hikvision verbunden.

Die Integration `prohand/gladys-hikvision` im Store deckt Hikvision-Kameras und -Rekorder ab, nicht
die Alarmanlage AX PRO: Beide lassen sich nebeneinander installieren.

## Voraussetzungen

- Eine Zentrale Hikvision AX PRO (DS-PWA32, DS-PWA64, DS-PWA96 …) oder ein AX Hub, im lokalen
  Netzwerk von Gladys aus erreichbar. Gib ihr eine feste Adresse in deinem Router.
- Ein **Benutzer der Zentrale mit der Rolle Administrator**. Die Rolle Errichter oder ein
  Errichterkonto mit derselben E-Mail-Adresse verhindert das Scharfschalten (bekannt aus Home
  Assistant). Oft ist der Benutzer `admin` oder die E-Mail-Adresse des Hik-Connect-Kontos, das die
  Zentrale eingerichtet hat.
- Firmware: Home-Assistant-Nutzer nennen die Firmware 1.2.9 als die stabilste.

## Konfiguration

### Adresse der Zentrale

Die IP-Adresse (oder der Name) der Zentrale, zum Beispiel `192.168.1.50`. Ein Port kann folgen
(`192.168.1.50:8080`). Standardmäßig HTTP; schreibe `https://…`, wenn deine Zentrale ein gültiges
Zertifikat hat.

### Benutzer der Zentrale und Passwort

Benutzer und Passwort, mit denen sich Gladys anmeldet. **Nach einigen Fehlversuchen sperrt die
Zentrale den Benutzer** (oft für 30 Minuten): Beim ersten Fehler hört die Integration auf, die
Zentrale zu lesen, bis sich die Konfiguration ändert, eine Gerätesuche läuft oder du „Verbindung
testen“ drückst.

### Anmeldemethode

- **Sitzung (Weboberfläche)**: die Anmeldung der Weboberfläche der Zentrale, die auch Home Assistant
  nutzt. Standard.
- **HTTP Digest**: die Standard-ISAPI-Anmeldung. Probiere sie, wenn die Sitzung mit deiner Firmware
  scheitert.

### Scharfschalten über Gladys

- **Aus (nur Status)**: Gladys zeigt die Alarmanlage, ändert sie nie.
- **Nur scharfschalten** (Standard): Widget und Szenen-Aktion können scharfschalten.
- **Scharf- und unscharfschalten**: Beide können auch unscharfschalten. Wer deine Dashboards und Szenen
  nutzt, kann dann deine Alarmanlage unscharfschalten.

Die Alarmanlage wird nie wie ein Schalter gesteuert, auch nicht per Sprachassistent: Alle Funktionen
sind schreibgeschützt.

### Abfrage der Zentrale

Alle 10 Sekunden, **alle 30 Sekunden** (Standard, wie Home Assistant) oder jede Minute. Jede Abfrage
sind zwei Anfragen an die Zentrale. Die Zentrale sendet nichts von sich aus: Ein Alarm oder ein
Moduswechsel erscheint bei der nächsten Abfrage. Sehr häufiges Abfragen kann kleine Zentralen
instabil machen.

### Sprache der Namen und Texte

Die Sprache der Namen der Funktionen und der Bereiche und Zonen ohne Namen in der Zentrale
(standardmäßig Französisch). Gladys behält die Namen, die beim Hinzufügen eines Geräts gewählt wurden.

### Aktionen

**Verbindung testen** meldet sich an der Zentrale an und liest Bereiche und Zonen. Nichts wird scharf-
oder unscharfgeschaltet. Ein abgelehnter oder gesperrter Benutzer wird noch einmal versucht.

## Die Geräte

Füge unter **Integrationen → Hikvision AX PRO → Entdecken** die gewünschten Geräte hinzu.

**Ein Bereich** (Subsystem der Zentrale, „AX PRO House“):

| Funktion            | Werte                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------- |
| Modus               | Unscharf, Extern scharf, Intern scharf, Urlaub scharf, Ausgangsverzögerung                  |
| Alarm läuft         | 1, solange der Bereich in Alarm ist, bis er unscharfgeschaltet wird                         |
| Zentrale erreichbar | 0, solange die Zentrale nicht antwortet (die anderen Werte sind dann die zuletzt gelesenen) |

**Eine Zone** (ein Melder), je nach Typ und gemeldeten Werten:

| Funktion                                                       | Werte                                                    |
| -------------------------------------------------------------- | -------------------------------------------------------- |
| Öffnung, Bewegung, Rauch, Wasserleck, Kohlenmonoxid, Ausgelöst | Was der Melder sieht (ein Öffnungsmelder: 0 offen, 1 zu) |
| Alarm läuft                                                    | 1, solange die Zone in Alarm ist                         |
| Sabotage                                                       | 1, wenn der Sabotageschutz offen ist                     |
| Batterie, Batterie schwach                                     | Stand in % und schwache Batterie (Funkmelder)            |
| Signal                                                         | Funksignal, wie die Zentrale es angibt (Funkmelder)      |
| Temperatur, Luftfeuchtigkeit                                   | Wenn der Melder sie misst                                |
| Melder erreichbar                                              | 0, wenn die Zentrale den Melder verloren hat             |

## Das Widget

Füge das Widget **AX-PRO-Alarmanlage** zu einem Dashboard hinzu. Es zeigt den Modus der Bereiche
(oder des unter **Bereich (leer: alle)** gewählten Bereichs), die gerade auslösenden Zonen, die
Störungen der Zonen (Batterie schwach, Sabotage, nicht erreichbar) und die Knöpfe **Extern scharf**,
**Intern scharf** und **Unscharf**, die „Scharfschalten über Gladys“ erlaubt. Unscharfschalten fragt
nach einer Bestätigung. Der aktuelle Modus ist mit einem Häkchen markiert.

Einstellungen: **Auslösende Zonen anzeigen**, **Störungen anzeigen**, **Knöpfe anzeigen**.

## Szenen-Auslöser

- **AX-PRO-Alarm ausgelöst**: Ein Bereich ist in Alarm gegangen. Filter: der Bereich. Variablen: der
  Bereich, die Zonen im Alarm.
- **AX PRO scharf oder unscharf**: Ein Bereich ist in einem anderen Modus angekommen (Unscharf, Extern
  scharf, Intern scharf, Urlaub scharf), per Bedienteil, Fernbedienung, Hik-Connect oder Gladys.
  Filter: der Bereich, der neue Modus. Variablen: der neue Modus, der Bereich.

Beim Start der Integration löst ein bereits laufender Alarm einmal „AX-PRO-Alarm ausgelöst“ aus (der Container kann während eines Einbruchs neu starten); der aktuelle Modus löst nichts aus. Eine abgebrochene Ausgangsverzögerung ist kein Moduswechsel.

## Szenen-Aktion

**AX PRO scharf- oder unscharfschalten**: schaltet einen Bereich extern oder intern scharf oder
unscharf, oder alle, wenn kein Bereich gewählt ist. Die Ausgabe nennt den Modus, der direkt nach dem
Befehl gelesen wird (oft die Ausgangsverzögerung). Lehnt die Zentrale ab (offene Zone, Störung,
Benutzerrechte), zeigt die Szene den Fehler.

## Szenen-Beispiele

- Bei **AX-PRO-Alarm ausgelöst**: eine Nachricht mit den Zonen im Alarm senden, das Licht einschalten.
- Wenn alle das Haus verlassen haben: **AX PRO scharf- oder unscharfschalten**, Extern scharf.
- Bei **AX PRO scharf oder unscharf** mit dem Modus Unscharf: die Alarmleuchten ausschalten.

## Fehlerbehebung

- **„Die Zentrale hat Benutzer oder Passwort abgelehnt“**: Prüfe sie in der Konfiguration. Gladys hört
  beim ersten Fehler auf, damit die Zentrale den Benutzer nicht sperrt.
- **„Die Zentrale hat den Benutzer gesperrt“**: Warte auf die Entsperrung (oft 30 Minuten), prüfe das
  Passwort und speichere dann die Konfiguration.
- **„Die Zentrale antwortet nicht“**: Prüfe die Adresse und ob Gladys das Netzwerk der Zentrale
  erreicht.
- **„Die Zentrale antwortet, aber nicht wie eine AX PRO“**: Prüfe die Adresse oder wähle die andere
  Anmeldemethode.
- **Die Zentrale lässt sich nicht scharfschalten**: Schließe offene Zonen, prüfe die Batterien und
  nutze einen Benutzer mit der Rolle Administrator. Die Diagnose von Hik-Connect sagt, warum die
  Zentrale nicht scharfschaltet.

Um zu sehen, was die Integration tut, setze die Protokollstufe `LOG_LEVEL=debug`.

## Grenzen

- Nur periodische Abfrage: Ein Alarm erscheint in Gladys bei der nächsten Abfrage (standardmäßig nach
  30 Sekunden).
- Noch kein Überbrücken von Zonen, keine Steuerung von Sirenen oder Relais, keine Geräte für
  Bedienteile oder Repeater.
- Der Urlaubsmodus wird angezeigt, aber nicht als Befehl angeboten.
- Das Funksignal ist die Zahl, die die Zentrale angibt, ohne Einheit.

## Daten und Sicherheit

Adresse, Benutzer und Passwort bleiben in der Konfiguration von Gladys. Die Integration speichert
nichts in `/data`, spricht nur mit der Zentrale im lokalen Netzwerk und schreibt nie das Passwort oder
die Sitzung in ihre Protokolle. Beim Beenden schließt sie ihre Sitzung auf der Zentrale.

Danksagung: Protokoll und veröffentlichte Antworten stammen aus
[petrleocompel/hikaxpro_hacs](https://github.com/petrleocompel/hikaxpro_hacs) und
[petrleocompel/hikaxpro](https://github.com/petrleocompel/hikaxpro) (MIT).
