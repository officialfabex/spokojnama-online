# spokojnama.online

Mały, przeglądarkowy świat z czterema postaciami zaprojektowanymi w Blenderze 5.3.

## Uruchomienie lokalne

Otwórz folder projektu w terminalu i uruchom prosty serwer plików:

```bash
python -m http.server 8000
```

Następnie otwórz `http://localhost:8000`. Strona ładuje Three.js z jsDelivr, a modele GLB z katalogu `models/`.

## Sterowanie

- Kliknij postać na dole, aby ją wybrać.
- Wpisz ksywkę i wybierz **Wejdź do świata**.
- Poruszaj postacią klawiszami WASD lub strzałkami. Spacja podskakuje.
- Przeciągnij myszą po scenie, aby zmienić widok kamery.

## Modele

`build_models.py` tworzy cztery modele GLB i edytowalną scenę `models/spokojnama-postacie.blend` w Blenderze 5.3. Render podglądowy zapisuje jako `models/podglad-postaci.png`.

```bash
blender --background --python build_models.py
```

