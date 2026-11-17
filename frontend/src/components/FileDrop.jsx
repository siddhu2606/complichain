import { useRef, useState } from 'react';
import { CloudUpload, FileText, X } from 'lucide-react';
import { fileSize } from '../services/format.js';
import { ALLOWED_TYPES_LABEL } from '../services/hash.js';
import { Button } from './ui.jsx';

export default function FileDrop({ file, onFile, accept = '.pdf,.png,.jpg,.jpeg,.docx', hint = `${ALLOWED_TYPES_LABEL}, up to 10 MB` }) {
  const input = useRef(null);
  const [over, setOver] = useState(false);

  const pick = (list) => {
    if (list && list[0]) onFile(list[0]);
  };

  if (file) {
    return (
      <div className="drop has">
        <span className="dot">
          <FileText size={16} />
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{file.name}</strong>
          <span className="small">{fileSize(file.size)}</span>
        </div>
        <Button variant="ghost" size="sm" icon={X} onClick={() => onFile(null)}>
          Remove
        </Button>
      </div>
    );
  }

  return (
    <div
      className={`drop${over ? ' over' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current.click())}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        pick(e.dataTransfer.files);
      }}
    >
      <CloudUpload size={26} strokeWidth={1.7} />
      <div>
        <strong>Choose a file</strong> or drop it here
      </div>
      <span className="small">{hint}</span>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept || undefined}
        onChange={(e) => {
          pick(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
