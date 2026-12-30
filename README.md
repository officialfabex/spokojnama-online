# spokojnama.online

Lekki świat 3D z czterema rigowanymi postaciami. Modele zostały zbudowane i wyrenderowane w Blenderze 5.3, a następnie wyeksportowane jako glTF 2.0 GLB wraz z animacjami Idle i Walk.

## Gra

Strona używa Three.js z jsDelivr. Wybierz postać, wpisz ksywkę i kliknij **Wejdź do świata**. Poruszanie działa na WASD lub strzałkach, a spacja podskakuje. Mysz obraca kamerę.

## GitHub Pages

Repozytorium jest przygotowane do wdrożenia z gałęzi `main` i katalogu `/` (plik `.nojekyll` pozwala serwować pliki GLB bez przetwarzania przez Jekyll). Po pushu GitHub Pages publikuje stronę automatycznie.

## Modele i rig

`build_models.py` generuje modele z wagami kości, animacje i edytowalną scenę `models/spokojnama-postacie.blend`:

```bash
blender --background --python build_models.py
```

Każdy GLB zawiera rig z kośćmi tułowia, głowy, ramion, przedramion, dłoni, ud, łydek i stóp oraz klipy `Idle · spokojny oddech` i `Walk · spacer`.

