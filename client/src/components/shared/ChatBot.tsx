import { useState, useRef, useEffect } from 'react';
import { MessageCircle, X, Send, Bot, User } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Message {
  id: string;
  role: 'user' | 'bot';
  text: string;
}

const RULES: { patterns: RegExp[]; response: string }[] = [
  {
    patterns: [/\b(hello|hi|hey|namaste|good morning|good afternoon|good evening)\b/i],
    response: "Hello! I'm the QMS Assistant, your guide to Quantum Kairoz. Ask me about deviations, CAPA, OOS, documents, audits, market complaints, recalls, calibration, training, or GMP requirements such as Schedule M.",
  },
  {
    patterns: [/what.*platform|about.*quantum kairoz|overview.*system|what.*modules/i],
    response: "**Quantum Kairoz** is a quality and laboratory platform for pharmaceutical companies:\n• **Quality events**: deviations, CAPA, change control\n• **DMS**: SOPs, specifications, protocols\n• **LIMS**: samples, testing, OOS, stability, CoA\n• **Audits, inspections and risk**\n• **Market complaints and product recall**\n• **Supplier qualification, calibration and training**\nWhat you see depends on your licence and access rights.",
  },
  {
    patterns: [/schedule m|indian gmp|\bcdsco\b|drugs and cosmetics/i],
    response: "**Revised Schedule M (Indian GMP)**\nNotified as G.S.R. 922(E) on 28 December 2023 under the Drugs Rules. It strengthens requirements for:\n• Pharmaceutical quality system and quality risk management\n• Product quality review\n• Qualification and validation\n• Change control, complaints, recall and self-inspection\n• Computerised systems and documentation\nCheck the CDSCO website for current compliance dates.",
  },
  {
    patterns: [/\brecall\b|mock recall/i],
    response: "**Product Recall**\n• Class I, II and III recalls, and mock recalls\n• Batches, distribution list and quantity reconciliation\n• Authority notifications with deadlines\n• CDSCO's recall guideline sets maximum times by class; confirm them in the current version\n• Open: Product Recall",
  },
  {
    patterns: [/complaint/i],
    response: "**Market Complaints**\n• Log by product, batch, market and reporter\n• Classify as critical, major or minor\n• Check the batch record and retained sample\n• Link to a deviation, CAPA or recall\n• Open: Market Complaints",
  },
  {
    patterns: [/\boos\b|\boot\b|out.of.spec|out.of.trend/i],
    response: "**Out-of-Specification (OOS)**\n• Phase I: laboratory investigation (analyst, instrument, standard, sample preparation)\n• Phase II: full investigation, including manufacturing review\n• Results are not discarded without a documented, assignable cause\n• A confirmed OOS can lead to a deviation or CAPA\n• Open: LIMS → OOS Investigations",
  },
  {
    patterns: [/\bcapa\b|corrective.*preventive|corrective action/i],
    response: "**CAPA**\n• Raise from a deviation, audit finding, OOS, complaint or risk\n• 5-Why and fishbone investigation\n• Action plan with owners and due dates\n• Effectiveness check before closure\n• Open CAPA from the left menu",
  },
  {
    patterns: [/deviation|\bnc\b|non.?conform/i],
    response: "**Deviations and Non-Conformances**\n• Classify as critical, major or minor\n• Record immediate action and affected batches\n• Check for similar past deviations\n• Link to CAPA\nAudit non-conformances are tracked in the Audit module.",
  },
  {
    patterns: [/change control|change request|\bccr\b|\bmoc\b/i],
    response: "**Change Control**\n• Assess impact on documents, training, validation, regulatory filings and suppliers\n• Action plan with owners and due dates\n• Approval, implementation and post-implementation review\n• Follows the change management principles of ICH Q10\n• Open Change Control from the left menu",
  },
  {
    patterns: [/\bfmea\b|failure mode|\brisk\b|ich q9/i],
    response: "**Quality Risk Management (ICH Q9)**\n• Risk registers and assessments\n• Risk matrix and FMEA scoring\n• Controls, residual risk and periodic review\n• Links to CAPA, change control, documents and training\n• Open Risk from the left menu",
  },
  {
    patterns: [/supplier|vendor/i],
    response: "**Supplier Qualification**\n• API, excipient, packaging and service suppliers\n• Approved supplier list by material and site\n• Certificates, quality agreements and expiry dates\n• Corrective action requests and scorecards\n• Open: Supplier Qualification",
  },
  {
    patterns: [/stability|retained sample/i],
    response: "**Stability**\n• Studies with long-term and accelerated conditions\n• Pull schedule and results by time point\n• Excursion records\n• Long-term storage for India is commonly 30 °C / 75 % RH (Zone IVb)\n• Open: LIMS → Stability",
  },
  {
    patterns: [/\blims\b|sample|\bcoa\b|certificate of analysis|laborator/i],
    response: "**LIMS**\n• Sample registration, worklists and result entry\n• Specifications and test methods (IP, BP, USP, in-house)\n• Reagents, reference standards, working standards and columns\n• OOS, stability, environmental and water monitoring\n• Certificates of Analysis",
  },
  {
    patterns: [/batch|lot number|\brelease\b/i],
    response: "**Batches and Release**\n• Batches are registered in LIMS with samples and results\n• Batch release is recorded with an electronic signature\n• Deviations, complaints and recalls refer to the batch number\n• Open: LIMS → Batches",
  },
  {
    patterns: [/calibrat|instrument/i],
    response: "**Calibration**\n• Instrument register, plans and due dates\n• As-found and as-left results against tolerance\n• Out-of-tolerance impact assessment\n• Daily and in-use checks\n• Open: Calibration",
  },
  {
    patterns: [/training|\blms\b|learning|qualification/i],
    response: "**Training and Qualification**\n• Courses, SOP read-and-understand, and exams\n• On-the-job training sign-off\n• Training matrix, certificates and expiry\n• Open: Training & Qualification",
  },
  {
    patterns: [/regulatory inspection|inspection|us ?fda|who.?gmp|mhra/i],
    response: "**Inspection Management**\n• CDSCO, State FDA, WHO, US FDA, EU, MHRA and customer inspections\n• Request log during the inspection\n• Observations, responses and commitments with due dates\n• Open: Inspection Management",
  },
  {
    patterns: [/\baudit\b(?!.*trail)|self.?inspection/i],
    response: "**Audit Management**\n• Self-inspections, supplier audits and process audits\n• Pharma checklists such as GMP, data integrity, GLP, GDP and cleaning validation\n• Findings linked to non-conformances and CAPA\n• Open: Audit",
  },
  {
    patterns: [/alcoa|data integrity|audit trail|part 11|e.?signature/i],
    response: "**Data Integrity (ALCOA+)**\nRecords should be attributable, legible, contemporaneous, original and accurate, and also complete, consistent, enduring and available.\n• Changes are kept in the audit trail with user, date and time\n• Key approvals use an electronic signature\n• Open: Audit Trail",
  },
  {
    patterns: [/document|dms|\bsop\b|\bbmr\b|protocol|specification/i],
    response: "**Document Management (DMS)**\n• SOPs, specifications, protocols and forms\n• Review, approval, effective date and periodic review\n• Controlled copies and print control\n• Read-and-understand acknowledgement\n• Open: DMS",
  },
  {
    patterns: [/ich q10|pharmaceutical quality system|\bpqs\b/i],
    response: "**ICH Q10: Pharmaceutical Quality System**\nIts four elements are:\n• Process performance and product quality monitoring\n• CAPA\n• Change management\n• Management review\nKnowledge management and quality risk management are the enablers.",
  },
  {
    patterns: [/eu gmp|annex 1\b|annex 11/i],
    response: "**EU GMP**\n• Annex 1: manufacture of sterile medicinal products\n• Annex 11: computerised systems\n• Annex 15: qualification and validation\nThe Audit module includes a sterile manufacturing checklist based on Annex 1.",
  },
  {
    patterns: [/dashboard|kpi|key.*indicator/i],
    response: "**Dashboards**\nLive figures are shown on the main dashboard, and each module has its own dashboard. Click a figure to open the records behind it.",
  },
  {
    patterns: [/navigate|where.*find|how.*go|go to|which.*menu/i],
    response: "**Finding your way**\nUse the left menu to open a module. **My work** lists what is waiting for you. Setup screens are under Configuration.",
  },
  {
    patterns: [/help|support|contact|report.*issue/i],
    response: "**Getting help**\n• Ask me about a module or a GMP topic\n• For access problems, contact your QA or system administrator\n• To report a fault: info@forgequantumsolution.com",
  },
];

const DEFAULT = "I don't have an answer for that. You can ask me about:\n• Deviations, CAPA, change control and risk\n• LIMS, OOS, stability and CoA\n• DMS, training, calibration and suppliers\n• Market complaints, recall, audits and inspections\n• Schedule M, ICH Q9 / Q10, ALCOA+ and EU GMP";

function getResponse(query: string): string {
  for (const rule of RULES) {
    if (rule.patterns.some(p => p.test(query))) return rule.response;
  }
  return DEFAULT;
}

function BotText({ text }: { text: string }) {
  return (
    <div className="space-y-0.5">
      {text.split('\n').map((line, i) => {
        const html = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
        return <p key={i} className="text-xs leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </div>
  );
}

const INIT: Message = {
  id: 'init',
  role: 'bot',
  text: "Hi! I'm the QMS Assistant. Ask me about Quantum Kairoz modules, GMP requirements, or where to find something.",
};

const SUGGESTIONS = ['What modules are available?', 'Revised Schedule M', 'OOS handling', 'ALCOA+ data integrity'];

export default function ChatBot() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([INIT]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typing]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150);
  }, [open]);

  function send(text = input.trim()) {
    if (!text) return;
    const userMsg: Message = { id: `u${Date.now()}`, role: 'user', text };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setTyping(true);
    setTimeout(() => {
      setMessages(prev => [...prev, { id: `b${Date.now()}`, role: 'bot', text: getResponse(text) }]);
      setTyping(false);
    }, 500);
  }

  return (
    <>
      {/* Floating button. Deliberately docked further from the corner than a bare
          24px/24px offset, and kept below Ant Design's overlay z-index range
          (modals/drawers/popovers sit at 1000+), so it never renders on top of an
          open dialog or a page's own bottom-right toolbar controls. */}
      <button
        onClick={() => setOpen(o => !o)}
        title={open ? 'Close assistant' : 'Open QMS Assistant'}
        aria-label={open ? 'Close QMS Assistant' : 'Open QMS Assistant'}
        style={{
          position: 'fixed', bottom: '28px', right: '28px',
          zIndex: 40,
          width: '46px', height: '46px', borderRadius: '50%',
          background: open ? '#EF4444' : '#0D0E17',
          border: '2px solid #F59E0B',
          boxShadow: '0 4px 24px rgba(0,0,0,0.35)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', transition: 'transform 150ms, background 150ms',
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.transform = 'scale(1.08)'; }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.transform = 'scale(1)'; }}
      >
        {open ? <X size={16} color="#fff" /> : <MessageCircle size={19} color="#F59E0B" />}
      </button>

      {/* Panel */}
      {open && (
        <div
          style={{
            position: 'fixed', bottom: '84px', right: '28px',
            zIndex: 40, width: '340px', height: '480px',
            borderRadius: '16px', border: '1px solid #E2E8F0',
            background: '#fff', boxShadow: '0 20px 60px rgba(0,0,0,0.18)',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-surface-border shrink-0" style={{ backgroundColor: '#1A1A2E' }}>
            <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ backgroundColor: '#C9A84C' }}>
              <Bot size={14} className="text-white" />
            </div>
            <div>
              <p className="text-xs font-semibold text-white leading-none">QMS Assistant</p>
              <p className="text-[10px] text-slate-400 mt-0.5">Quantum Kairoz Platform Guide</p>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3 py-3 space-y-3 bg-slate-50">
            {messages.map(msg => (
              <div key={msg.id} className={cn('flex gap-2', msg.role === 'user' && 'flex-row-reverse')}>
                <div
                  className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center mt-0.5"
                  style={{ backgroundColor: msg.role === 'bot' ? '#1A1A2E' : '#CBD5E1' }}
                >
                  {msg.role === 'bot'
                    ? <Bot size={12} className="text-white" />
                    : <User size={12} className="text-slate-600" />}
                </div>
                <div
                  className={cn(
                    'max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed',
                    msg.role === 'bot'
                      ? 'bg-white border border-surface-border text-ink shadow-sm'
                      : 'text-white'
                  )}
                  style={msg.role === 'user' ? { backgroundColor: '#1A1A2E' } : {}}
                >
                  {msg.role === 'bot' ? <BotText text={msg.text} /> : <p className="text-xs">{msg.text}</p>}
                </div>
              </div>
            ))}

            {typing && (
              <div className="flex gap-2">
                <div className="w-6 h-6 rounded-full flex items-center justify-center" style={{ backgroundColor: '#1A1A2E' }}>
                  <Bot size={12} className="text-white" />
                </div>
                <div className="bg-white border border-surface-border rounded-xl px-3 py-2.5 shadow-sm flex gap-1 items-center">
                  {[0, 1, 2].map(i => (
                    <span
                      key={i}
                      className="w-1.5 h-1.5 rounded-full bg-slate-300 animate-bounce"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Suggestions (only on first message) */}
            {messages.length === 1 && !typing && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {SUGGESTIONS.map(s => (
                  <button
                    key={s}
                    onClick={() => send(s)}
                    className="text-[10px] px-2 py-1 rounded-full bg-white border border-slate-200 text-slate-600 hover:border-slate-400 hover:text-slate-800 transition-colors"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="flex items-center gap-2 px-3 py-2.5 border-t border-surface-border bg-white shrink-0">
            <input
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              placeholder="Ask about QMS, CAPA, GMP..."
              className="flex-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-400/20 placeholder:text-slate-400"
            />
            <button
              onClick={() => send()}
              disabled={!input.trim()}
              className="w-7 h-7 rounded-lg flex items-center justify-center disabled:opacity-40 transition-opacity"
              style={{ backgroundColor: '#1A1A2E' }}
            >
              <Send size={12} className="text-white" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
