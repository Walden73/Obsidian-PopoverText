# PopoverText

**Auteur : FluXart Studio — [www.fluxart.fr](https://www.fluxart.fr)**

Extension Obsidian : transforme une sélection de texte en popover éditable en markdown.

## Fonctionnement

1. **Clic droit** sur une sélection de texte.
2. Le menu contextuel propose **« Créer un PopoverText »**. Si un popover porte déjà cette sélection, il propose **« Supprimer ce popover »** et **« Modifier ce popover »** à la place.
3. Une fenêtre s'ouvre avec une zone de saisie **markdown**.
4. Le popover est **scalable** : curseur d'échelle (50 % → 250 %) en pied de fenêtre, plus poignée de redimensionnement en bas à droite. La fenêtre se déplace par son en-tête. **L'échelle choisie est conservée** : l'aperçu au survol l'utilise automatiquement.
5. En bas à droite : **bouton vert (encoche)** = valider et enregistrer · **croix rouge** = annuler et fermer (Échap aussi).
6. Tout est **stocké en JSON** (`data.json` dans le dossier du plugin, exportable depuis les réglages).
7. Le passage concerné reste dans la note, **souligné en pointillés**.
8. **Survol** d'un texte pointillé → le popover s'affiche, **texte brut uniquement** (ni date, ni nom de note). Il disparaît en **fondu après 2 s** si la souris quitte le lien ou le popover, ou si on clique ailleurs dans la page.
9. Dans le popover, le texte **défile à la souris ou à la flèche du clavier**.
10. **Clic dans le popover** (ou `Entrée` au clavier) → **édition en ligne**.
    Le bloc de texte lui-même devient éditable : mêmes couleurs, même taille, même retour à la ligne que l'affichage en lecture.
    - `Cmd/Ctrl + Entrée` ou perte du focus → enregistre
    - `Échap` → annule
    - Le collé reste en texte brut
    - Le fondu de 2 s est suspendu pendant la saisie
    - Un clic ailleurs dans la page enregistre l'édition puis referme le popover

## Réglages

Onglet **PopoverText** :

- **Couleurs inversées** — l'aperçu au survol s'affiche avec les couleurs opposées à la fenêtre d'édition (thème clair → aperçu sombre, thème sombre → aperçu clair). L'aperçu déjà ouvert change immédiatement.
- Compteur + export JSON.
- Liste déroulante de tous les popovers avec **Date — Nom de la note — Contenu du popover — Lien direct vers la note** (`obsidian://open?vault=…&file=…`), plus les actions Enregistrer / Ouvrir la note / Modifier / Supprimer.

## Installation manuelle

Dossier d'installation (dans le vault **Tekos**) :

```
/Users/walden/Mon Drive/Kikar/Tekos/.obsidian/plugins/popoverText/
```

Le nom du dossier est libre : `popoverText` est conservé tel quel. Seul l'`id`
du manifest reste en minuscules (`popovertext`), car Obsidian l'impose.

### Mise à jour

```bash
cd "/Volumes/SSD Rapidor/BANK DOCUMENTS/Mes-Codes/Obsidian-PopoverText"
node build.js
cp dist/main.js dist/manifest.json dist/styles.css \
   "/Users/walden/Mon Drive/Kikar/Tekos/.obsidian/plugins/popoverText/"
```

Puis redémarrer Obsidian, ou `Reload app without saving` dans la palette.

### Vérification

```bash
node verify.js "/Users/walden/Mon Drive/Kikar/Tekos/.obsidian/plugins/popoverText"
```

Affiche `PRÊT` si l'installation est cohérente.

## Fichiers

| Fichier | Rôle |
|---|---|
| `manifest.json` | Métadonnées (auteur : FluXart Studio) |
| `main.js` | Menu contextuel, création, cycles de vie |
| `popover.js` | Fenêtre d'édition + aperçu au survol |
| `annotations.js` | Soulignement pointillé (StateField CodeMirror 6) |
| `storage.js` | Persistance JSON |
| `settings.js` | Onglet de réglages |
| `styles.css` | Styles |
| `build.js` | Fusionne les modules → `dist/main.js` autonome |
| `verify.js` | Contrôle de l'installation |

Le code source est réparti en modules pour la lisibilité, mais le plugin
installé est **un seul `main.js` autonome** : Obsidian ne peut pas manquer
un fichier.