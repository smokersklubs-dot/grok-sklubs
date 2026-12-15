import { useLocale } from "../i18n";

// Kept with the dialog. Every new label must cover all seven supported locales.
const phrase = (fr: string, en: string, es: string, de: string, it: string, pt: string, zh: string) => ({ fr, en, es, de, it, pt, zh });
const labels = {
  sharing: phrase("Partage et données", "Sharing and data", "Compartir y datos", "Freigabe und Daten", "Condivisione e dati", "Partilha e dados", "共享和数据"),
  invited: phrase("Partagés avec moi", "Shared with me", "Compartidos conmigo", "Mit mir geteilt", "Condivisi con me", "Partilhados comigo", "与我共享"),
  owner: phrase("Propriétaire", "Owner", "Propietario", "Eigentümer", "Proprietario", "Proprietário", "所有者"),
  viewer: phrase("Lecteur", "Viewer", "Lector", "Lesen", "Lettore", "Leitor", "查看者"),
  commenter: phrase("Commentateur", "Commenter", "Comentarista", "Kommentieren", "Commentatore", "Comentador", "评论者"),
  contributor: phrase("Contributeur", "Contributor", "Colaborador", "Mitwirken", "Collaboratore", "Colaborador", "贡献者"),
  editor: phrase("Éditeur", "Editor", "Editor", "Bearbeiten", "Editor", "Editor", "编辑者"),
  revoke: phrase("Retirer aussi ses commentaires, propositions et données personnelles ?", "Also remove their comments, proposals and personal data?", "¿Eliminar sus comentarios, propuestas y datos personales?", "Auch Kommentare, Vorschläge und persönliche Daten entfernen?", "Rimuovere anche commenti, proposte e dati personali?", "Apagar também comentários, propostas e dados pessoais?", "同时删除此人的评论、提案和个人数据？"),
  none: phrase("Aucun accès", "No access", "Sin acceso", "Kein Zugriff", "Nessun accesso", "Sem acesso", "无权限"),
  access: phrase("Accès de l’équipe", "Team access", "Acceso del equipo", "Teamzugriff", "Accesso del gruppo", "Acesso da equipa", "团队访问"),
  noMembers: phrase("Aucun autre membre dans tes espaces de travail.", "No other workspace members.", "No hay otros miembros.", "Keine weiteren Mitglieder.", "Nessun altro membro.", "Sem outros membros.", "没有其他工作区成员。"),
  warning: phrase("Les invités peuvent lire les données partagées et copier le code embarqué. Révoquer leur accès ne supprime pas leurs copies ni un lien public.", "Guests can read shared data and copy embedded code. Revocation keeps copies and public links intact.", "Los invitados pueden leer los datos compartidos y copiar el código. Revocar el acceso conserva copias y enlaces públicos.", "Gäste können gemeinsame Daten lesen und Code kopieren. Kopien und öffentliche Links bleiben nach dem Entzug bestehen.", "Gli ospiti possono leggere i dati condivisi e copiare il codice. La revoca non elimina copie e link pubblici.", "Os convidados podem ler dados partilhados e copiar o código. Revogar o acesso mantém cópias e ligações públicas.", "受邀者可以读取共享数据并复制嵌入的代码。撤销权限不会删除副本或公共链接。"),
  permissions: phrase("Le contributeur peut modifier les données partagées. L’éditeur peut aussi proposer du code sur les projets privés compatibles.", "Contributors can edit shared data. Editors can also propose code on supported private projects.", "Los colaboradores pueden editar datos compartidos. Los editores también pueden proponer código en proyectos privados compatibles.", "Mitwirkende ändern gemeinsame Daten. Bearbeiter können in geeigneten privaten Projekten auch Code vorschlagen.", "I collaboratori modificano i dati condivisi. Gli editor possono proporre codice nei progetti privati compatibili.", "Colaboradores editam dados partilhados. Editores também propõem código em projetos privados compatíveis.", "贡献者可以修改共享数据。编辑者还可为支持的私有项目提出代码更改。"),
  comments: phrase("Commentaires", "Comments", "Comentarios", "Kommentare", "Commenti", "Comentários", "评论"),
  send: phrase("Publier le commentaire", "Post comment", "Publicar comentario", "Kommentar senden", "Pubblica commento", "Publicar comentário", "发表评论"),
  personal: phrase("Mes données", "My data", "Mis datos", "Meine Daten", "I miei dati", "Os meus dados", "我的数据"),
  shared: phrase("Données partagées", "Shared data", "Datos compartidos", "Gemeinsame Daten", "Dati condivisi", "Dados partilhados", "共享数据"),
  open: phrase("Charger", "Load", "Cargar", "Laden", "Carica", "Carregar", "加载"),
  refresh: phrase("Actualiser", "Refresh", "Actualizar", "Aktualisieren", "Aggiorna", "Atualizar", "刷新"),
  previous: phrase("Précédent", "Previous", "Anterior", "Zurück", "Indietro", "Anterior", "上一页"),
  next: phrase("Suivant", "Next", "Siguiente", "Weiter", "Avanti", "Seguinte", "下一页"),
  changes: phrase("Propositions", "Proposals", "Propuestas", "Vorschläge", "Proposte", "Propostas", "提案"),
  source: phrase("Source actuelle", "Current source", "Código actual", "Aktueller Code", "Codice attuale", "Código atual", "当前代码"),
  proposal: phrase("Code proposé", "Proposed source", "Código propuesto", "Vorgeschlagener Code", "Codice proposto", "Código proposto", "建议代码"),
  propose: phrase("Soumettre pour validation", "Submit for review", "Enviar para revisión", "Zur Prüfung einreichen", "Invia per revisione", "Enviar para revisão", "提交审核"),
  accept: phrase("Appliquer le code", "Apply code", "Aplicar código", "Code anwenden", "Applica codice", "Aplicar código", "应用代码"),
  reject: phrase("Refuser", "Reject", "Rechazar", "Ablehnen", "Rifiuta", "Recusar", "拒绝"),
  stale: phrase("Version modifiée. Copie tes changements avant de recharger.", "Version changed. Copy your edits before reloading.", "La versión ha cambiado. Copia los cambios antes de recargar.", "Neue Version. Änderungen vor dem Laden kopieren.", "Versione cambiata. Copia le modifiche prima di ricaricare.", "Versão alterada. Copia as alterações antes de recarregar.", "版本已更改。重新加载前请复制修改。"),
  invalid: phrase("Vérifie le format et la taille.", "Check the format and size.", "Revisa formato y tamaño.", "Format und Größe überprüfen.", "Verifica formato e dimensioni.", "Verifica o formato e o tamanho.", "请检查格式和大小。"),
  copy: phrase("Créer une copie privée", "Create a private copy", "Crear copia privada", "Private Kopie erstellen", "Crea copia privata", "Criar cópia privada", "创建私人副本"),
  empty: phrase("La copie ne reprend ni les droits ni les données saisies.", "The copy excludes access grants and saved inputs.", "La copia excluye permisos y datos introducidos.", "Ohne Berechtigungen und gespeicherte Eingaben.", "La copia esclude permessi e dati inseriti.", "A cópia exclui permissões e dados introduzidos.", "副本不包含授权和已输入的数据。"),
  destination: phrase("Bot destinataire", "Destination bot", "Bot de destino", "Zielbot", "Bot di destinazione", "Bot de destino", "目标助手"),
  save: phrase("Enregistrer", "Save", "Guardar", "Speichern", "Salva", "Guardar", "保存"),
  saved: phrase("Enregistré", "Saved", "Guardado", "Gespeichert", "Salvato", "Guardado", "已保存"),
  erase: phrase("Effacer les données", "Clear data", "Borrar datos", "Daten löschen", "Cancella dati", "Apagar dados", "清空数据"),
  download: phrase("Exporter en JSON", "Export JSON", "Exportar JSON", "JSON exportieren", "Esporta JSON", "Exportar JSON", "导出 JSON"),
  replace: phrase("Remplacer à partir du JSON", "Replace from JSON", "Reemplazar desde JSON", "Durch JSON ersetzen", "Sostituisci da JSON", "Substituir por JSON", "使用 JSON 替换"),
  sensitive: phrase("Le code de la création peut lire les données autorisées. Évite les informations sensibles.", "Artifact code can read permitted data. Avoid sensitive information.", "El código puede leer los datos permitidos. Evita información confidencial.", "Der Code kann freigegebene Daten lesen. Vermeide sensible Angaben.", "Il codice può leggere i dati autorizzati. Evita dati sensibili.", "O código pode ler dados autorizados. Evita informação sensível.", "代码可以读取已授权的数据。请勿输入敏感信息。"),
  discard: phrase("Fermer et perdre les modifications non envoyées ?", "Close and discard unsent changes?", "¿Cerrar y descartar cambios pendientes?", "Schließen und ungesendete Änderungen verwerfen?", "Chiudere e scartare le modifiche non inviate?", "Fechar e perder as alterações por enviar?", "关闭并放弃未提交的更改？"),
};
export function useSharingText() {
  const language = useLocale();
  return (key: keyof typeof labels) => labels[key][language as keyof typeof labels.owner] ?? labels[key].en;
}
