import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { Modal } from '../ui';
import { PlushCollectionPicker } from './PlushCollectionPicker';
import type { PlushSelection } from './catalog.mjs';

export function PlushCollectionDialog({value,active,notice,onChange,onApply,onClose}:{
  value:PlushSelection;active:PlushSelection|null;notice:'saved'|'storageError'|null;
  onChange:(value:PlushSelection)=>void;onApply:()=>void;onClose:()=>void;
}) {
  const t=useT();
  return createPortal(<Modal title={t('plush.title')} onClose={onClose} size="xl" className="plush-dialog">
    <PlushCollectionPicker value={value} onChange={onChange} onApply={onApply}
      applied={value.shapeId===active?.shapeId&&value.colorId===active?.colorId}/>
    {notice==='storageError'&&<p className="plush-dialog-notice" role="alert">{t('plush.storageError')}</p>}
  </Modal>,document.body);
}
