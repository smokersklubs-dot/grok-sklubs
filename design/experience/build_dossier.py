#!/usr/bin/env python3
"""Build the Zouvane direction dossier from evidence, concepts and verified captures.

Requires reportlab and Pillow. This script places existing assets into a document;
it does not synthesize, retouch, or replace character illustrations.
"""
from pathlib import Path
import argparse
import csv
from collections import Counter
from xml.sax.saxutils import escape

from PIL import Image
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor, Color, white
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, Table, TableStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
W, H = 842, 595
M = 44
INK = '#1E2024'
MUTED = '#5A5F67'
PAPER = '#F4F2EE'
LINE = '#DAD5CB'
BRAND = '#B23F1B'
SOFT = '#FAE7DE'
INDIGO = '#525DD6'
DATE = '30 novembre 2026'

parser = argparse.ArgumentParser()
parser.add_argument('--output', required=True)
parser.add_argument('--captures', default=str(HERE / 'captures'))
args = parser.parse_args()
OUT = Path(args.output)
OUT.parent.mkdir(parents=True, exist_ok=True)
CAP = Path(args.captures)
for name, f in [('Body', 'OpenSans-Regular.ttf'), ('Bold', 'OpenSans-Bold.ttf'), ('Italic', 'OpenSans-Italic.ttf')]:
    pdfmetrics.registerFont(TTFont(name, '/usr/share/fonts/truetype/open-sans/' + f))
pdfmetrics.registerFontFamily('Body', normal='Body', bold='Bold', italic='Italic', boldItalic='Bold')

c = canvas.Canvas(str(OUT), pagesize=(W, H), pageCompression=1)
c.setTitle('Zouvane - Direction produit, marque et personnages')
c.setAuthor('Dossier de direction produit - proposition de travail')
c.setSubject('Identité originale proposée et système historique audité - 30 novembre 2026')
page = 0
page_titles = []


def box(x, top, w, h, fill=white, stroke=None, radius=12):
    c.setFillColor(HexColor(fill) if isinstance(fill, str) else fill)
    c.setStrokeColor(HexColor(stroke or fill) if isinstance(stroke or fill, str) else stroke or fill)
    c.roundRect(x, H-top-h, w, h, radius, fill=1, stroke=bool(stroke))


def text(t, x, top, size=11, color=INK, font='Body'):
    c.setFillColor(HexColor(color)); c.setFont(font, size)
    c.drawString(x, H-top-size, t)


def p(t, x, top, w, size=11.1, color=INK, bold=False, leading=None):
    style = ParagraphStyle('p', fontName='Bold' if bold else 'Body', fontSize=size,
                           leading=leading or size*1.47, textColor=HexColor(color),
                           spaceAfter=0, allowWidows=0, allowOrphans=0)
    item = Paragraph(t, style)
    _, h = item.wrap(w, 500)
    if top + h > H-35:
        raise ValueError(f'Text exceeds page {page}: {t[:100]}')
    item.drawOn(c, x, H-top-h)
    return top+h


def rule(y, x=M, w=W-2*M):
    c.setStrokeColor(HexColor(LINE)); c.setLineWidth(.65)
    c.line(x, H-y, x+w, H-y)


def start(kicker, title, sub=None, cover=False):
    global page
    if page: c.showPage()
    page += 1; page_titles.append(title)
    c.bookmarkPage(f'page-{page}')
    c.addOutlineEntry(title, f'page-{page}', level=0)
    if cover:
        return
    c.setFillColor(HexColor(PAPER)); c.rect(0,0,W,H,fill=1,stroke=0)
    text('ZOUVANE', M, 22, 9, BRAND, 'Bold')
    text(kicker.upper(), 140, 23, 8.5, MUTED)
    p(title, M, 55, W-2*M, 26, INK, True, 32)
    if sub: p(sub, M, 97, W-2*M, 10.5, MUTED)
    rule(552)
    text('DOSSIER DE DIRECTION PRODUIT  /  ' + DATE, M, 563, 7.5, MUTED)
    c.setFillColor(HexColor(MUTED)); c.setFont('Body',8)
    c.drawRightString(W-M,H-572,f'{page:02d}')


def source(t):
    p('Source : ' + escape(t), M, 527, W-2*M, 7.5, MUTED, leading=10)


def photo(path, x, top, w, h, mode='contain'):
    path = Path(path)
    if not path.exists(): raise FileNotFoundError(path)
    iw, ih = Image.open(path).size
    factor = min(w/iw, h/ih) if mode=='contain' else max(w/iw,h/ih)
    dw, dh = iw*factor, ih*factor
    dx, dy = x+(w-dw)/2, H-top-h+(h-dh)/2
    c.saveState()
    if mode != 'contain':
        clip = c.beginPath(); clip.rect(x,H-top-h,w,h); c.clipPath(clip,stroke=0,fill=0)
    c.drawImage(str(path),dx,dy,dw,dh,mask='auto')
    c.restoreState()


def excerpt(path, x, top, w, h):
    """Top-aligned document excerpt; the original asset remains unchanged."""
    iw, ih = Image.open(path).size
    dh=ih*w/iw
    c.saveState(); clip=c.beginPath(); clip.rect(x,H-top-h,w,h); c.clipPath(clip,stroke=0,fill=0)
    c.drawImage(str(path),x,H-top-dh,w,dh,mask='auto'); c.restoreState()


def caption(t, x, top, w):
    return p(t,x,top,w,8.5,MUTED,leading=12)


def table(headers, rows, widths, x=M, top=143, size=10, pad=8):
    st=ParagraphStyle('cell',fontName='Body',fontSize=size,leading=size*1.36,textColor=HexColor(INK))
    hd=ParagraphStyle('head',parent=st,fontName='Bold',textColor=white)
    data=[[Paragraph(escape(str(v)),hd) for v in headers]]
    data += [[Paragraph(str(v),st) for v in row] for row in rows]
    t=Table(data,colWidths=widths,hAlign='LEFT')
    t.setStyle(TableStyle([
        ('BACKGROUND',(0,0),(-1,0),HexColor(INK)),
        ('ROWBACKGROUNDS',(0,1),(-1,-1),[white,HexColor('#EEEAE3')]),
        ('VALIGN',(0,0),(-1,-1),'TOP'),
        ('LEFTPADDING',(0,0),(-1,-1),pad),('RIGHTPADDING',(0,0),(-1,-1),pad),
        ('TOPPADDING',(0,0),(-1,-1),pad),('BOTTOMPADDING',(0,0),(-1,-1),pad),
        ('LINEBELOW',(0,0),(-1,0),.6,HexColor(INK))
    ]))
    _, height=t.wrap(W-2*M,H)
    if top+height>520: raise ValueError(f'Table exceeds page {page}: {height}, top {top}')
    t.drawOn(c,x,H-top-height)
    return top+height


def bullet(title, body, x, top, w, number=None):
    if number:
        box(x,top+1,24,24,SOFT,radius=7); text(str(number),x+7,top+5,10,BRAND,'Bold')
        x+=36; w-=36
    y=p(title,x,top,w,12,INK,True)
    return p(body,x,y+7,w,10.7,MUTED)+20


def panel(title, body, x, top, w, h, fill=white):
    box(x,top,w,h,fill)
    p(title,x+17,top+14,w-34,12,INK,True)
    p(body,x+17,top+40,w-34,10.5,MUTED)


IDENTITY = HERE / 'identity'

# Cover and four new identity pages. Historical evidence remains dated below.
start('Marque / produit / personnages','Zouvane - Vos idées prennent forme.',cover=True)
c.setFillColor(HexColor('#F3E8DC')); c.rect(0,0,W,H,fill=1,stroke=0)
photo(IDENTITY/'casting-v1.png',0,185,W,431)
text('ZOUVANE',44,31,15,'#845A3B','Bold')
p('Vos idées<br/>prennent forme.',44,76,690,42,INK,True,48)
p('Votre équipe IA, dans un seul espace.',46,193,690,15,INK)
text('DIRECTION PRODUIT',610,35,9,'#845A3B','Bold')
text(DATE,610,54,9,MUTED)
rule(535,44,754)
p('Proposition de marque et de casting original. Nom, concepts et intégration restent à valider.',44,544,754,9,INK)
text('ORU / VEK / NIM / TAV  -  CONCEPT VISUEL GÉNÉRÉ, SANS MASTER 3D',44,567,7.2,MUTED)

start('Identité / 01','Zouvane, un nom pour toute l’équipe.','Une marque indépendante pour les conversations, les missions, les créations et les agents.')
table(['Piste','Lecture et intention','Décision de conception'],[
 ['Zouvane','zou-vane ; 7 lettres ; 2 syllabes','Recommandation de travail. Sonorité souple, extensible à tout le produit. Une lettre de plus que la préférence affinée de 5-6 lettres.'],
 ['Orkune','or-kune ; 6 lettres ; 2 syllabes','Alternative plus ferme et technique. Pseudonyme public déjà utilisé ; tester la lecture et l’évocation fantastique de « ork ».'],
 ['Arpune','ar-pune ; 6 lettres ; 2 syllabes','Réserve plus technique. La proximité avec « harpon » rend la piste moins adaptée à la chaleur recherchée.']
],[108,210,436],top=143,size=10.1,pad=10)
left_y=345
p('Un choix sonore, pas une étymologie inventée.',44,left_y,364,12,INK,True)
p('Zouvane permet une identité propre sans imposer le nom d’un modèle ou d’une fonction. Les sept destinations gardent leurs noms usuels. Le nom et le domaine ne sont pas déclarés disponibles.',44,left_y+35,364,10.5,MUTED)
p('Le contrôle des voisins a changé la sélection.',434,left_y,364,12,INK,True)
p('Kivune est trop proche de Kivun, déjà employé dans l’IA et les logiciels. Ayrune est trop proche d’airuneai. Zoven et Zuvano Relira restent des voisins plus éloignés consignés au dossier.',434,left_y+35,364,10.5,MUTED)
p('<link href="https://www.kivun.site/" color="'+BRAND+'">Kivun Systems</link>  /  <link href="https://airuneai.com/" color="'+BRAND+'">airuneai</link>  /  <link href="https://zoven.fr/" color="'+BRAND+'">ZOVEN</link>  /  <link href="https://zuvanorelira.net/index" color="'+BRAND+'">Zuvano Relira</link>',44,479,754,9.5,BRAND)
source('IDENTITE-DE-MARQUE.md ; repérage web du 29 novembre UTC, nuit du 29 au 30 novembre 2026. Pas de disponibilité juridique établie.')

start('Identité / 02','Quatre présences, un langage commun.','Un casting de référence proposé pour Zouvane ; les rôles restent distincts des modèles et des permissions.')
new_cast=[
 ('oru-v1.png','Oru','Coordination','Arche ivoire asymétrique. Clarifier, organiser et faire apparaître les décisions.'),
 ('vek-v1.png','Vek','Analyse','Pli bleu pétrole à deux étages. Examiner les sources et exposer les incertitudes.'),
 ('nim-v1.png','Nim','Création','Éventail corail ouvert. Proposer des variantes et donner forme aux idées.'),
 ('tav-v1.png','Tav','Exécution','Pont olive large et stable. Suivre les actions, leurs limites et leurs résultats.')]
for i,(file,name,role,body) in enumerate(new_cast):
    x=44+i*193
    box(x,143,175,326,white,radius=11)
    photo(IDENTITY/file,x+3,153,169,175)
    text(name,x+16,339,19,INK,'Bold')
    text(role,x+16,369,10.5,BRAND,'Bold')
    p(body,x+16,397,143,9.7,MUTED,leading=13.8)
p('Signature commune : céramique satinée, deux yeux ovales encastrés, aucune bouche et une encoche diagonale bronze. La silhouette doit rester identifiable sans dépendre de la couleur.',44,486,754,10.5,MUTED)
source('identity/casting-v1.png et quatre portraits générés ; concepts à contrôler et valider, pas modèles 3D ni composants animés livrés.')

start('Identité / 03','Une personnalité utile au travail.','Le ton accompagne les décisions. Les faits, les sources et les actions restent vérifiables.')
table(['Personnage','Formulation proposée','Comportement attendu'],[
 ['Oru','« Voici les décisions à prendre avant de lancer la mission. »','Clarifier le périmètre et présenter un choix concret.'],
 ['Vek','« Deux sources confirment ce point ; le reste est à vérifier. »','Relier les affirmations aux sources réellement consultées.'],
 ['Nim','« Je propose deux directions, avec un aperçu pour chacune. »','Montrer une différence utile et permettre le retour sur un choix.'],
 ['Tav','« Le brouillon est prêt. L’envoi attend votre validation. »','Distinguer préparation, autorisation et exécution effective.']
],[100,327,327],top=143,size=10.2,pad=12)
panel('L’état du travail est prioritaire','Décision requise, en cours, pause, échec et résultat incertain restent lisibles avec une photo ou sans animation. Le personnage ne certifie pas la réussite.',44,398,364,108,SOFT)
panel('Une présence calme et reconnaissable','Ivoire, encre, détails bronze et accents du casting. Les grandes images présentent l’équipe ; les petites tailles demandent une adaptation dédiée.',434,398,364,108)
source('IDENTITE-DE-MARQUE.md ; PERSONNAGES-ORIGINAUX.md ; référentiel opérationnel dans ARCHITECTURE-ET-PARCOURS.md.')

start('Identité / 04','Du concept visuel au système de production.','Le nouveau casting est une proposition concrète. Sa validation et son intégration restent des étapes distinctes.')
panel('Nouvelle identité : 5 images PNG','Une planche commune et quatre portraits générés. Les prompts sont conservés ; aucun modèle 3D, rig ni SVG n’est livré.',44,143,364,91)
panel('Historique audité : 32 fichiers','6 références, 24 GIF et 2 affiches. Ce compte décrit l’ancien système et n’inclut pas les cinq images du nouveau casting.',434,143,364,91)
table(['Étape','Travail à réaliser','Critère de passage'],[
 ['1. Valider','Nom, ton, casting et hiérarchie de marque.','Choix documentés sur une composition concrète ; aucune approbation utilisateur n’est supposée.'],
 ['2. Stabiliser','Masters de face, profil et trois quarts ; silhouette, matière, yeux et signe commun.','Chaque vue représente le même personnage. Alpha et contours sont contrôlés sur clair et sombre.'],
 ['3. Adapter','Petites tailles, versions vectorielles, états et mouvement réduit.','Nom et état restent accessibles ; l’identité se reconnaît sans couleur seule.'],
 ['4. Intégrer','Surfaces web et mobile ; migration du nom visible sans réécrire les preuves historiques.','Les conversations, liens et créations existants restent retrouvables.']
],[95,302,357],top=253,size=9.7,pad=10)
source('Nouveaux concepts : design/experience/identity et prompts.json. Aucun droit exclusif, dépôt de marque ou domaine disponible n’est garanti.')

# 02 Method / framing
start('01 / Diagnostic','Une base riche, une expérience à unifier.','La nouvelle marque s’appuie sur un audit distinct du système historique Sklubot.')
for i,(n,l) in enumerate([('142','capacités inventoriées'),('8','vues principales actuelles'),('28','sections de réglages'),('3','familles historiques auditées')]):
    x=M+i*193
    box(x,145,175,87,white); text(n,x+16,153,29,BRAND,'Bold'); p(l,x+17,195,145,10,MUTED)
y=265
for title,body in [
 ('Ce qui est établi','Inspection du code et des assets du dépôt. Les 142 capacités sont un inventaire de besoins et de limites, pas 142 fonctionnalités certifiées disponibles dans chaque compte.'),
 ('Ce qui est illustré','Les anciennes captures sélectionnées proviennent de galeries de développement avec scénarios fictifs. Les nouvelles vues portent la mention Prototype.'),
 ('Ce qui reste une proposition','Zouvane et ses quatre personnages, la navigation cible, les règles de mouvement et les évolutions d’architecture sont des recommandations de conception.')]:
    y=bullet(title,body,M,y,W-2*M)
source('Base main f5d099e ; PR #10 non fusionnée, 6f5e59a ; docs/experience ; captures et fixtures du dépôt.')

# 03 Objects
start('02 / Architecture produit','Conversation, mission, résultat.','Trois objets liés, conservés et retrouvables : le socle de tous les parcours.')
for x,t,b in [(44,'Conversation','L’intention, les échanges et les précisions.'),(304,'Mission','Le responsable, les limites, le suivi et les décisions.'),(564,'Résultat','Un livrable versionné, relié à ses sources.')]:
    panel(t,b,x,159,234,102)
c.setStrokeColor(HexColor(BRAND)); c.setLineWidth(1.5)
for x in [278,538]:
    c.line(x,H-210,x+26,H-210); c.line(x+21,H-206,x+26,H-210); c.line(x+21,H-214,x+26,H-210)
panel('Décisions','Chaque demande ouvre la bonne carte et son contexte exact.',174,298,234,92,SOFT)
panel('Sources et versions','Chaque résultat conserve son origine, ses révisions et ses exports.',434,298,234,92,SOFT)
for xa,xb in [(421,291),(681,551)]:
    c.line(xa,H-261,xa,H-280); c.line(xa,H-280,xb,H-280); c.line(xb,H-280,xb,H-298)
p('Contrat de navigation',M,420,210,13,INK,True)
p('Depuis un résultat : retrouver la mission et la conversation. Depuis une décision : ouvrir le bon message. Après rechargement : conserver l’objet et l’onglet sélectionnés.',M+220,417,534,11.1,MUTED)
source('Proposition issue de App.tsx, WorkspaceDock.tsx, InboxView.tsx, CommandPalette.tsx et store.ts.')

# 04 Technical architecture
start('03 / Architecture technique','Faire évoluer le système par domaines.','Une restructuration progressive ; les composants et les services existants restent exploitables.')
layers=[
 ('Surfaces','Web, mobile, ordinateur : même identité et mêmes statuts, densités adaptées.'),
 ('Navigation','Routes durables, objet sélectionné, brouillons et historique de navigation.'),
 ('Domaines','Conversations, missions, créations, connaissances, agents et applications.'),
 ('Contrats communs','Disponibilité des fonctions, permissions, budgets, versions et provenance.'),
 ('Exécution','Orchestration, adaptateurs fournisseurs, recherche, outils et environnements isolés.'),
 ('Données et contrôle','Objets persistants, événements, coûts confirmés, reprise et journal d’activité.')]
for i,(t,b) in enumerate(layers):
    y=143+i*58
    box(M,y,754,49,white if i%2==0 else '#EAE6DF',radius=9)
    p(t,M+15,y+10,170,11.5,INK,True)
    p(b,M+203,y+9,530,10.4,MUTED)
source('Architecture cible ; se greffe sur le frontend React et les services existants. Ce diagramme ne prouve pas un nouveau déploiement.')

# 05 Navigation
start('04 / Navigation','Sept destinations, une intention par espace.','Les réglages du compte, la facturation et l’administration restent dans la zone utilitaire.')
table(['Destination','Question utilisateur','Contenu principal'],[
 ['Accueil','Que dois-je regarder ou décider ?','Décisions, activité de l’équipe, incidents et synthèse du jour.'],
 ['Conversations','Où poursuivre cet échange ?','Discussions, fils, appels et historique.'],
 ['Missions','Où en est le travail confié ?','Objectifs, travaux longs, routines et automatisations.'],
 ['Créations','Où est mon résultat ?','Documents, artifacts, pages, images, audio, vidéo et versions.'],
 ['Connaissances','Quelles sources l’équipe peut-elle consulter ?','Fichiers importés, archives, collections, mémoire validée et accès.'],
 ['Agents','Qui fait quoi, avec quels moyens ?','Identité, rôle, capacités, modèle, ordinateur et limites.'],
 ['Applications','Quels services sont reliés ?','Connecteurs, comptes, canaux et état des connexions.']
],[119,240,395],size=10.1,pad=9)
source('Proposition de navigation ; mapping détaillé des 142 capacités dans OPTIONS-INTERFACE.csv.')

# 06-07 capability families from original inventory preserved in enriched CSV
mapping=ROOT/'docs/experience/OPTIONS-INTERFACE.csv'
fallback=ROOT.parent/'grok-sklubs/docs/grok-ultra-capabilities.csv'
rows=list(csv.DictReader((mapping if mapping.exists() else fallback).open(encoding='utf-8-sig')))
counts=Counter(r['domaine'] for r in rows)
family_routes=[
 ('Intelligence et modèles','Conversations / Agents','Fournisseur, modèle, compte facturé et disponibilité.'),
 ('Recherche et sources','Conversations / Connaissances','Sources consultables, citations et résultats conservés.'),
 ('Agents et automatisations','Agents / Missions','Rôles, déclencheurs, suivi, pause et reprise.'),
 ('Mémoire et import portable','Connaissances','Origine des données, portée, suppression et import volontaire.'),
 ('Fichiers et documents','Connaissances / Créations','Séparer fichiers sources et livrables produits.'),
 ('Artifacts et applications interactives','Créations / Atelier','Aperçu, code, versions, export et erreurs de compilation.'),
 ('Images et vidéo','Créations','Studios, progression, itérations, exports et coût.'),
 ('Voix et audio','Conversations / Créations','Écoute, parole, voix, transcription et fichiers audio.'),
 ('Connecteurs et canaux','Applications','Compte relié, accès, périmètre et état de connexion.'),
 ('Ordinateur et exécution','Atelier / Agents','Session, action en cours, arrêt, contrôle et accès.'),
 ('Applications web, mobile et bureau','Transversal','Identité et navigation cohérentes entre les surfaces.'),
 ('Équipes et collaboration','Agents / Administration','Responsables, partage, espaces et rôles.'),
 ('Sécurité et confidentialité','Applications / Réglages','Autorisations compréhensibles et traçabilité utile.'),
 ('Exploitation et fiabilité','Accueil / Administration','Fraîcheur, incident, reprise et diagnostic.'),
 ('Coûts et abonnements','Accueil / Réglages','Dépense, estimation, plafonds et compte facturé distincts.'),
 ('Entreprise et gouvernance','Administration','Politiques et droits selon le périmètre de l’organisation.'),
 ('Droits et limites propriétaires','Fiches de capacités','Ce qui est public, configurable, disponible ou non exposé.')]
# Preserve exact source names even if their spelling evolved.
actual=list(counts)
if len(actual)==17:
    family_routes=[(actual[i],route,desc) for i,(_,route,desc) in enumerate(family_routes)]
for part,chunk in enumerate([family_routes[:9],family_routes[9:]],1):
    start('05 / Couverture fonctionnelle',f'Les 17 familles de capacités ({part}/2).','Chaque ligne de l’inventaire possède une destination et un critère d’acceptation.')
    table(['Famille','Nb','Destination dominante','Règle de présentation'],[
        [f,str(counts.get(f,'')),r,d] for f,r,d in chunk
    ],[210,36,176,332],size=9.2,pad=7)
    source('Inventaire de PR #10, 142 IDs conservés ; mapping d’interface dans docs/experience/OPTIONS-INTERFACE.csv.')

start('05 / Maturité des capacités','Inventorier une capacité ne la rend pas disponible.','Les statuts du catalogue source sont conservés ; la configuration et la recette réelle restent nécessaires.')
table(['Statut source','Nb','Interprétation correcte'],[
 ['BASE','91','Du code existe dans la base auditée. Ce statut ne certifie ni la configuration de production ni chaque parcours fournisseur.'],
 ['AJOUT','16','Ajouts décrits dans PR #10. Ils restent distincts du code de main inspecté pour ce dossier.'],
 ['PARTIEL','9','Une partie du comportement est présente ; la limite et le critère d’acceptation précisent ce qui reste à faire.'],
 ['A_FAIRE','18','Travail à réaliser. Le prototype peut en montrer la place, sans simuler une intégration effective.'],
 ['EXTERNE','8','Dépendance à une offre, à un fournisseur ou à une capacité propriétaire non contrôlée par Sklubot.']
],[112,65,577],size=10.5,pad=13)
p('Un état commun de disponibilité',44,444,754,13,INK,True)
p('Disponible · À configurer · Non autorisée · Temporairement indisponible · Non livrée · Non prise en charge. Chaque état précise une raison et une action utile. Un travail encore à développer se distingue d’une limite du fournisseur.',44,473,754,11,MUTED)
source('142 exigences : statuts d’origine du catalogue de PR #10, non requalifiés en certification de production.')

# 08 existing command
start('06 / Interface existante','Le commandement existe déjà.','Le travail prioritaire porte sur la densité et la hiérarchie de l’information.')
excerpt(ROOT/'docs/screenshots/commandement/command-1440-light.png',44,145,494,342)
caption('Extrait d’une capture de galerie : vrais composants, agents et chiffres fictifs. Ce visuel n’atteste pas une session de production.',44,493,494)
y=149
for title,body in [
 ('À conserver','Le nom, le rôle, la mission et la phrase d’activité concrète.'),
 ('À rendre prioritaire','Les décisions, les incidents bloquants et les résultats prêts.'),
 ('À compacter','Les statistiques, les cartes inactives et les mentions répétées « aucun incident ».'),
 ('À approfondir sur demande','Ordinateur, consommation, historique et commandes avancées dans un détail d’agent.')]:
    y=bullet(title,body,565,y,232)
source('CommandView.tsx, command.css, web/src/dev/commandFixtures.ts, web/scripts/shots-command.mjs.')

# 09 existing atelier
start('07 / Atelier existant','L’édition a déjà plusieurs points d’appui.','Les aperçus, demandes de modification et étapes de création doivent partager un même espace de travail.')
photo(ROOT/'docs/screenshots/confort9/page-1440-dark.png',44,144,520,325)
caption('PagePreview dans une galerie historique. Ce n’est pas une capture de l’éditeur React proposé dans PR #10.',44,481,520)
y=145
for t,b in [('Une grande zone de travail','Le résultat occupe la surface principale ; la conversation reste accessible.'),('Une seule demande active','La cible de modification est visible et les champs concurrents sont évités.'),('Des versions lisibles','Aperçu, code et versions au même niveau ; conservation du brouillon lors des transitions.')]:
    y=bullet(t,b,590,y,208)
source('PagePreview.tsx, GalleryComfort9.tsx ; PR #10 pour ReactArtifactEditor et ses gardes de brouillon.')

# 10-13 verified prototype captures
capture_pages=[
 ('home-desktop-light.jpg','Décider d’abord. Superviser ensuite.','Accueil proposé : demandes prioritaires, missions et résultats dans une même lecture.'),
 ('atelier-desktop-dark.jpg','Travailler dans le résultat.','Conversation et atelier : aperçu, code et versions sans rupture de contexte.'),
 ('agents-desktop-light.jpg','Identifier l’agent en un regard.','Les portraits se placent dans les profils ; les capacités et les accès restent explicites.')]
for name,title,sub in capture_pages:
    shot=CAP/name
    if shot.exists():
        start('08 / Prototype proposé',title,sub)
        photo(shot,44,139,754,365)
        caption('Capture du prototype interactif. Exemples locaux ; aucune connexion IA ou action externe exécutée.',44,511,754)
mobile=CAP/'home-mobile-light.jpg'; mobile2=CAP/'agents-mobile-dark.jpg'
if mobile.exists() and mobile2.exists():
    start('09 / Mobile','Une surface à la fois. Les mêmes repères.','Le téléphone conserve les intentions du bureau, avec une composition adaptée.')
    photo(mobile,55,139,170,368); photo(mobile2,259,139,170,368)
    y=150
    for t,b in [('Quatre accès et Plus','Une navigation primaire courte, avec accès aux sept espaces.'),('Priorité aux décisions','Une demande actionnable doit apparaître avant les détails de supervision.'),('Discussion / Travail / Résultat','Les surfaces se succèdent au lieu de devenir trois colonnes miniatures.'),('Cibles tactiles confortables','Objectif produit de 44 px ; libellés explicites et retour arrière visible.')]:
        y=bullet(t,b,470,y,328)
    source('Captures du prototype ; objectif 44 px distinct du minimum AA WCAG 2.2 de 24 px et de ses exceptions.')

# 14 visual system
start('Système historique audité / Direction visuelle','Le socle visuel reste documenté.','Ces valeurs sont les jetons actuels ; la nouvelle identité demande ses propres masters et règles de validation.')
colors=[('Fond clair','#F4F2EE'),('Surface','#FFFFFF'),('Texte','#1E2024'),('Marque','#B23F1B'),('Fond sombre','#131416'),('Marque sombre','#FF8D66')]
for i,(label,value) in enumerate(colors):
    x=44+i*128
    box(x,151,111,69,value,stroke=LINE,radius=8)
    text(label,x,231,9.5,INK,'Bold'); text(value,x,248,9,MUTED)
panel('Typographie','Corps 15-16 px ; libellés réguliers 14 px ; métadonnées 12-13 px ; titres 24-28 px. Une échelle nommée, pas une taille différente par composant.',44,293,364,153)
panel('Espacement et mouvement','Grille de 4 px ; cartes espacées de 16-24 px ; rayons limités. Les animations expriment une activité utile et se calment en lecture ou en édition.',434,293,364,153)
p('Dans le système historique, l’orange guide l’action et les couleurs des personnages identifient les agents. Pour Zouvane aussi, le statut doit posséder un mot et une icône, indépendants de la couleur d’identité.',44,468,754,11,MUTED)
source('Tokens actuels dans web/src/styles/tokens.css ; échelle typographique et règles de densité proposées.')

# 15 families
start('Système historique audité / Personnages','Mascot, Dots, Muse : les trois familles auditées.','Ces références historiques sont conservées comme preuves. Le nouveau casting proposé comprend Oru, Vek, Nim et Tav.')
for i,(file,t,b) in enumerate([
 ('juno_3d.jpg','Mascot','Ancienne famille expressive et personnalisable. Juno apparaît dans plusieurs variantes du dépôt.'),
 ('type_dots_1x1.jpg','Dots','Ancienne famille minimale. La référence carrée diffère du cercle observé dans l’interface.'),
 ('type_muse_1x1.jpg','Muse','Ancienne famille lumineuse et abstraite. Une référence existante, distincte du nouveau casting.')]):
    x=44+i*260
    photo(ROOT/'docs/characters'/file,x,142,234,234)
    text(t,x,390,16,INK,'Bold')
    p(b,x,421,234,10.8,MUTED)
source('docs/characters : références existantes, non approuvées ; formes et comportements actuels dans Character.tsx.')

# 16 Juno consistency
start('Système historique audité / Cohérence','Juno : quatre variantes dans les sources.','Un cas d’audit qui justifie le contrat d’identité du nouveau casting ; Juno n’est pas la future marque.')
photo(ROOT/'docs/characters/juno_3d.jpg',44,144,300,300)
caption('Indigo, volume galet, grands yeux, joues roses et antenne à lumière jaune : la référence 3D actuelle.',44,456,300)
table(['Contexte actuel','Variation observée'],[
 ['Création du premier agent','Galet indigo ; configuration par défaut sans antenne ni joues.'],
 ['Image 3D','Galet indigo ; joues roses et antenne jaune.'],
 ['Promotion vidéo','Cercle indigo ; yeux ronds, joues, antenne rose.'],
 ['Galerie commandement','Mochi orange, casque et joues dans un scénario fictif.']
],[130,290],x=378,top=145,size=10.1,pad=10)
p('Enseignement pour Zouvane',378,402,420,13,INK,True)
p('Versionner les silhouettes et les détails d’Oru, Vek, Nim et Tav. Contrôler les portraits, les grandes images et les futures petites tailles contre la même référence. La personnalisation d’un agent ne modifie pas le casting de communication.',378,429,420,10.7,MUTED)
source('server/src/publicsignup.ts, DEFAULT_CHARACTER, extract-characters.tsx, commandFixtures.ts et juno_3d.jpg.')

# 17 team
start('Système historique audité / Équipe','L’ancien casting n’était pas stabilisé.','Cette image de groupe documente l’historique ; elle ne représente pas les nouveaux personnages de Zouvane.')
photo(ROOT/'docs/characters/team_16x9.jpg',44,138,754,280,mode='contain')
p('Référence existante : dix personnages.',44,428,345,11.5,INK,True)
p('Les exemples promotionnels nomment six agents : Juno, Max, Léa, Noé, Iris et Oscar. D’autres pages utilisent d’autres noms. Le casting doit être documenté et versionné.',44,452,345,10.5,MUTED)
p('Nouvelle proposition : quatre références.',442,428,356,11.5,INK,True)
p('Oru, Vek, Nim et Tav disposent d’une planche commune et de portraits. Leurs rôles restent distincts des modèles et des accès ; l’identité ne constitue pas une permission.',442,452,356,10.5,MUTED)
source('team_16x9.jpg ; casting promotionnel dans marketing/promo/src/build/extract-characters.tsx.')

start('Système historique audité / Palette','La gamme historique reste documentée.','Onze couleurs nommées existent dans le code audité ; elles ne définissent pas les masters du nouveau casting.')
photo(ROOT/'docs/characters/palette_16x9.jpg',44,133,754,260)
caption('Référence visuelle existante de palette. Les couleurs du code restent la source de vérité pour l’interface.',44,401,754)
palette=[('Clay','#A9634A'),('Ember','#DD5230'),('Amber','#C08310'),('Moss','#5A8739'),('Teal','#138A84'),('Sky','#2C86CF'),('Indigo','#525DD6'),('Plum','#8C4BA6'),('Rose','#CF4576'),('Slate','#607086')]
for i,(name,value) in enumerate(palette):
    x=44+i*76
    box(x,438,61,24,value,radius=6); text(name,x,470,8.3,INK,'Bold'); text(value,x,487,7.4,MUTED)
source('web/src/lib/colors.ts ; Ink dépend du thème. L’image de référence n’est pas un nuancier colorimétrique contractuel.')

# 18 operational states
start('14 / États et mouvement','L’expression ne doit pas masquer l’état du travail.','L’information opérationnelle reste lisible sans mouvement, sans son et sans perception de la couleur.')
table(['Couche','Exemples','Priorité et règle'],[
 ['Mission','Prête, en cours, décision requise, pause, erreur','Le libellé et l’action suivante restent la source de vérité.'],
 ['Disponibilité','Moteur, connecteur, ordinateur','Un bureau fermé ne signifie pas que l’agent entier est indisponible.'],
 ['Interaction','Écoute, parole','Montrer ce qui capte ou produit de l’audio, avec contrôle explicite.'],
 ['Expression','Joie, euphorie, respiration','Effet transitoire de priorité inférieure à une décision ou à une erreur.']
],[126,235,393],size=10.4,pad=11)
panel('Écart actuel','L’euphorie est prioritaire dans botState.ts. Le personnage n’a pas d’état erreur, pause ou hors ligne équivalent aux statuts opérationnels du commandement.',44,403,364,100,SOFT)
panel('Règle cible','Une célébration peut accompagner un résultat, mais ne certifie pas sa qualité. Une question en attente reste visible, même si le personnage sourit.',434,403,364,100)
source('web/src/lib/botState.ts, CommandView.tsx, cheer.ts ; recommandations de présentation de l’activité inspirées de Fluent 2.')

start('Système historique audité / Expressions','Huit états illustrés, neuf états dans le web.','Les exports anciens documentent un écart. Les animations du nouveau casting restent à produire.')
photo(ROOT/'docs/characters/states_sheet.jpg',44,149,754,282)
caption('Planche existante : trois familles et huit états. Fichier 1 264 × 474 px ; les détails fins ont une définition limitée.',44,439,754)
p('Écart à conserver',44,473,130,12,INK,True)
p('L’écoute existe dans le web mais manque aux exports historiques. Pour le nouveau casting, pause, erreur et indisponibilité restent des repères opérationnels distincts des expressions.',182,471,616,10.7,MUTED)
source('states_sheet.jpg, 24 GIF et web/src/lib/botState.ts. L’illustration d’un sourire ne constitue pas une preuve de succès.')

# 19 inventory
start('Système historique audité / Assets','32 fichiers historiques, inventoriés séparément.','Ce compte exclut la planche et les quatre portraits de la nouvelle proposition Zouvane.')
for i,(n,t,b) in enumerate([('6','images de référence','Portraits, équipe, palette et planche d’états.'),('24','animations GIF','Trois familles × huit états ; environ 200 px.'),('2','affiches de promotion','Formats paysage et portrait, recomposés.')]):
    x=44+i*260; box(x,145,234,132,white)
    text(n,x+17,157,30,BRAND,'Bold'); p(t,x+17,203,200,12,INK,True); p(b,x+17,231,200,9.8,MUTED)
y=312
for t,b in [
 ('Ce qui manque dans la sélection','Fichiers 3D éditables, vues de rotation, masters détourés et conventions complètes d’export. Aucune provenance de génération ne doit être inventée.'),
 ('Ce qu’il faut verrouiller','Silhouette, proportions, yeux, couleur, accessoire, matière et cadrage ; déclinaisons clair/sombre et tailles 24/40/80 px.'),
 ('Ce qu’il faut compléter','L’état écoute manque aux GIF. Les petits exports ne conviennent pas à une grande impression. Le manifeste conserve dimensions, statut, provenance connue et empreinte SHA-256.')]:
    y=bullet(t,b,44,y,754)
source('ASSETS-PERSONNAGES.csv : 32 assets ; détails techniques et lacunes dans BIBLE-PERSONNAGES.md.')

# 20 mobile parity
start('Système historique audité / Mobile','Des écarts de parité à résoudre.','Le constat porte sur l’ancien système ; le nouveau casting demande un contrat commun aux différentes surfaces.')
table(['Dimension','Web observé','Mobile observé','Cible'],[
 ['Apparence','Mascot, Dots et Muse','Type Dots/Muse ignoré','Même personnage de référence sur les surfaces.'],
 ['États','Neuf états expressifs','Quatre déclarés, trois calculés','Contrat opérationnel commun.'],
 ['Accessoires','Six options + aucun','Antenne, halo et pousse','Même accessoire ou simplification documentée.'],
 ['Détails','Joues, clignement, intensité','Plusieurs options ignorées','Réduction cohérente, pas changement d’identité.'],
 ['Mouvement réduit','Règles CSS présentes','Pas de prise en charge repérée','Préférence respectée sur chaque surface.'],
 ['Photo personnalisée','Remplace le personnage','Parité non établie','Nom et statut accessibles indépendamment de l’image.']
],[112,195,209,238],size=10,pad=10)
source('web/src/components/Character.tsx ; mobile/src/components/Character.tsx ; inspection statique, pas validation sur appareil.')

# 21 contrast and accessibility
start('17 / Finition et accessibilité','Mesurer un défaut, corriger sa cause.','Le contraste des étapes actives en thème sombre est un défaut ciblé, pas un échec général du thème.')
box(44,151,364,146,'#1A1C1F')
box(434,151,364,146,'#1A1C1F')
for x,fg,label,ratio in [(44,'#FFFFFF','Avant : blanc littéral','2,27:1'),(434,'#17181B','Après : token on-strong','7,82:1')]:
    box(x+24,174,49,49,'#FF8D66',radius=25); text('2',x+43,185,17,fg,'Bold')
    p(label,x+95,178,240,11.5,'#ECEEF1',True)
    p(ratio,x+95,211,240,25,'#FF8D66',True)
    p('Même fond de marque : #FF8D66',x+24,259,305,9.5,'#A7ADB5')
table(['Exigence','Application dans le produit'],[
 ['Contraste','WCAG 2.2 : 4,5:1 pour le texte courant ; 3:1 pour le grand texte, avec exceptions prévues par la norme.'],
 ['Cible tactile','Objectif de confort à 44 px ; le critère AA 2.5.8 demande 24 px ou les exceptions prévues.'],
 ['Navigation','Focus visible, ordre logique, libellés et restitution du focus après fermeture d’un détail.'],
 ['Mouvement','Réduction des animations, sons distincts et état textuel conservé.']
],[142,612],top=324,size=10,pad=8)
source('Correction TrajectoryCard.css + check-contrast.mjs ; W3C WCAG 2.2, SC 1.4.3 et 2.5.8. Pas de certification globale annoncée.')

# 22 implementation priorities
start('18 / Réalisation','Un ordre de construction qui évite les reprises.','Les lots sont ordonnés par dépendance et risque ; aucune durée n’est promise sans chiffrage du développement.')
table(['Lot','Changements','Résultat vérifiable'],[
 ['1. Contrats','Objets conversation/mission/résultat, états, capacité disponible, identité de référence.','Un vocabulaire commun et des données explicites.'],
 ['2. Navigation','Sept espaces, routes durables, ouverture précise des décisions, cache de données commun.','Rechargement et retour arrière conservent le bon contexte.'],
 ['3. Atelier','Résultats transversaux, versions, brouillons, aperçu/code et erreur récupérable.','Un livrable se retrouve, se modifie et s’exporte.'],
 ['4. Personnages','Bible, casting, masters, états séparés, tailles et parité mobile.','Un agent reste reconnaissable partout.'],
 ['5. Finition','Tokens, densité, responsive, clavier, mouvements réduits et contenus d’aide.','Les parcours majeurs restent lisibles dans tous les états.'],
 ['6. Mise à l’épreuve','Comptes réels configurés, reprise réseau, budgets, incidents et tests de parcours.','Les promesses sont reliées à des preuves d’exécution.']
],[113,324,317],size=10.2,pad=10)
source('Priorisation de conception ; critères détaillés dans les audits et OPTIONS-INTERFACE.csv.')

# 23 scenarios
start('19 / Recette','Trois parcours doivent fonctionner de bout en bout.','Le niveau de qualité se juge sur les transitions, les erreurs et la reprise du travail.')
y=145
for n,t,b in [
 (1,'Obtenir et retrouver un premier résultat','Configurer un fournisseur autorisé, voir les capacités disponibles et joindre une source. Demander un livrable, l’ouvrir dans Créations, puis recharger et retrouver sa mission, sa version et ses sources.'),
 (2,'Reprendre une mission longue','Lancer un travail ; examiner l’activité ; ouvrir recherche ou ordinateur ; répondre à une demande ; interrompre puis reprendre ; constater que le brouillon, le suivi et les coûts restent cohérents.'),
 (3,'Prendre une décision précise','Partir du badge ; ouvrir la bonne carte parmi plusieurs demandes du même agent ; comprendre le compte et l’action ; autoriser une fois ou refuser ; vérifier la convergence des listes et des statuts.')]:
    y=bullet(t,b,M,y,754,n)
box(M,442,754,63,SOFT)
p('À observer aussi',M+17,453,150,11,INK,True)
p('390 / 768 / 1440 px ; clair / sombre ; clavier ; mouvement réduit ; vide ; erreur ; panne réseau ; absence de fournisseur ; plafond atteint.',M+176,453,555,10.5,MUTED)
source('Scénarios de recette proposés ; les vérifications réellement exécutées sont consignées dans VERIFICATION.md.')

# 24 handoff
start('20 / Transmission à l’outil de construction','Un cahier de réalisation exploitable.','Le dossier permet une implémentation indépendante à partir de comportements publics et de ton propre code.')
panel('Le brief à transmettre','Développe la direction Zouvane à partir du code historique Sklubot et des audits. Relie conversation, mission et résultat, puis réalise les lots décrits. Le prototype est une référence visuelle, pas un backend. Le choix définitif de marque reste à enregistrer.',44,147,754,101)
y=278
for t,b in [('Preuves et périmètre','Lis l’architecture, la matrice des 142 options et l’audit visuel. IDENTITE-DE-MARQUE et PERSONNAGES-ORIGINAUX décrivent la proposition ; BIBLE-PERSONNAGES conserve l’historique.'),('Règle de fiabilité','N’affiche aucune fonction comme active sans connexion et support réels. Sépare les réponses de démonstration des résultats d’un fournisseur. Les accès et quotas dépendent des comptes configurés.'),('Règle de livraison','Implémente un lot cohérent, vérifie son parcours complet, joins les captures et précise les écarts restants. Ne présente jamais une maquette comme une intégration déployée.')]:
    y=bullet(t,b,44,y,754)
source('Le brief n’exige ni code interne d’Anthropic/xAI/OpenAI, ni données propriétaires, ni contournement de refus.')

# 25 sources
start('21 / Sources et portée','Une proposition traçable et révisable.','Dossier établi le 30 novembre 2026. Les choix de conception restent séparés des faits observés.')
left=44; right=438
y=145
for t,b in [
 ('Code inspecté','Base main : f5d099e646827b1c4db55907a88d000e23926372. PR #10 non fusionnée : 6f5e59a886ff07a824d4da4df0072ee469afd5df.'),
 ('Deux ensembles visuels','32 fichiers historiques, provenance consignée dans l’inventaire. 5 nouveaux PNG générés dans design/experience/identity, avec prompts et statut de concept.'),
 ('Captures','Galeries historiques pour l’existant ; nouvelles captures du prototype local pour la cible. Les chiffres et missions illustratifs ne constituent pas des résultats commerciaux.'),
 ('Périmètre','Analyse statique du dépôt et vérification du prototype. Aucun accès à une instance de production Sklubot n’est revendiqué.')]:
    y=bullet(t,b,left,y,352)
refs=[
 ('W3C / WCAG 2.2','https://www.w3.org/TR/WCAG22/'),
 ('W3C / Taille des cibles','https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum'),
 ('Microsoft / Fluent 2 / Handoffs','https://fluent2.microsoft.design/handoffs'),
 ('Microsoft / Fluent 2 / Responsible AI','https://fluent2.microsoft.design/responsible-AI'),
 ('Anthropic / Artifacts','https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them')]
y=149
for name,url in refs:
    p(name,right,y,360,11,INK,True)
    p(f'<link href="{escape(url)}" color="{BRAND}">Ouvrir la source officielle</link>',right,y+24,360,10,BRAND)
    y+=64
p('Ces sources éclairent les règles d’accessibilité, la continuité du travail et les surfaces de résultat. Elles ne révèlent pas l’architecture interne des produits cités.',right,481,360,9.4,MUTED)
c.save()
print(f'{OUT}\n{page} pages\n{OUT.stat().st_size} bytes')
