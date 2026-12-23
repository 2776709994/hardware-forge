import React from 'react';
import { Code2, Cable, ShoppingBag, TerminalSquare, Share2 } from 'lucide-react';
import type { BomItem, FirmwareBundle, HardwareSpec, Lang, PinCheck, WiringItem } from '../types';
import type { SerialApi } from '../hooks/useSerialLink';
import { CodePanel } from './CodePanel';
import { WiringPanel, BomPanel } from './WiringAndBom';
import { BurnSerialPanel } from './BurnSerialPanel';

export type RightTab = 'code' | 'wiring' | 'bom' | 'burn';

interface Props {
  rightTab: RightTab;
  onTabChange: (t: RightTab) => void;
  spec: HardwareSpec;
  bundle: FirmwareBundle;
  wiring: WiringItem[];
  bom: BomItem[];
  pinChecks: PinCheck[];
  preChecks: PinCheck[];
  ownedIds: Set<string>;
  onToggleOwned: (id: string) => void;
  onLangChange: (l: Lang) => void;
  selectedGroup: string | null;
  selectedWireId: string | null;
  onSelectGroup: (g: string | null) => void;
  onSelectWire: (id: string | null) => void;
  serial: SerialApi;
  toast: (msg: string) => void;
  onShare: () => void;
  focusHighlight: boolean;
}

export const OutputDeck: React.FC<Props> = (props) => {
  const { rightTab, onTabChange, spec, wiring, bom, pinChecks, preChecks } = props;
  const allChecks = [...pinChecks, ...preChecks];
  const passCount = allChecks.filter((c) => c.pass).length;

  return (
    <section className={`panel output-deck ${props.focusHighlight ? 'demo-focus' : ''}`} data-demo-zone="output" data-testid="output-deck">
      <div className="output-header">
        <div className="output-tabs" role="tablist">
          <button className={`out-tab ${rightTab === 'code' ? 'active' : ''}`} onClick={() => onTabChange('code')} data-testid="tab-code">
            <Code2 size={15} /> 固件代码
          </button>
          <button className={`out-tab ${rightTab === 'wiring' ? 'active' : ''}`} onClick={() => onTabChange('wiring')} data-testid="tab-wiring">
            <Cable size={15} /> 接线清单 <span className="tab-badge">{wiring.length}</span>
          </button>
          <button className={`out-tab ${rightTab === 'bom' ? 'active' : ''}`} onClick={() => onTabChange('bom')} data-testid="tab-bom">
            <ShoppingBag size={15} /> 采购 BOM
          </button>
          <button className={`out-tab ${rightTab === 'burn' ? 'active' : ''}`} onClick={() => onTabChange('burn')} data-testid="tab-burn">
            <TerminalSquare size={15} /> 烧录 & 串口
            {props.serial.mode !== 'none' && <span className="live-green-dot" title="串口已连接" />}
          </button>
        </div>
        <button className="btn btn-ghost btn-tiny share-btn" onClick={props.onShare} title="复制带当前参数的可复现分享链接">
          <Share2 size={12} /> 分享方案
        </button>
      </div>

      <div className="output-body">
        {rightTab === 'code' && (
          <CodePanel
            spec={spec}
            bundle={props.bundle}
            wiring={wiring}
            bom={bom}
            onLangChange={props.onLangChange}
            onOpenPreflight={() => onTabChange('burn')}
            preflightPassCount={passCount}
            preflightTotal={allChecks.length}
            toast={props.toast}
          />
        )}
        {rightTab === 'wiring' && (
          <WiringPanel
            wiring={wiring}
            selectedGroup={props.selectedGroup}
            selectedWireId={props.selectedWireId}
            onSelectGroup={props.onSelectGroup}
            onSelectWire={props.onSelectWire}
            toast={props.toast}
          />
        )}
        {rightTab === 'bom' && (
          <BomPanel bom={bom} ownedIds={props.ownedIds} onToggleOwned={props.onToggleOwned} toast={props.toast} />
        )}
        {rightTab === 'burn' && (
          <BurnSerialPanel
            spec={spec}
            bundle={props.bundle}
            wiring={wiring}
            bom={bom}
            pinChecks={pinChecks}
            preChecks={preChecks}
            serial={props.serial}
            toast={props.toast}
          />
        )}
      </div>
    </section>
  );
};
