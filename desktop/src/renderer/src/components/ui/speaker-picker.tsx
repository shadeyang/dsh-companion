import { create } from 'zustand';
import { LuUserRound, LuChevronDown } from 'react-icons/lu';

type Person = { id: string; name: string; alias: string };
type State = { people: Person[]; lastVoice: string | null; choice: string };
const storage = 'companion.typedSpeaker';
const useSpeakers = create<State>(() => ({
  people: [],
  lastVoice: null,
  choice: localStorage.getItem(storage) || 'owner',
}));

export function setSpeakers(people: Person[], lastVoice: string | null) {
  const current = useSpeakers.getState().choice;
  const choice =
    ['owner', 'auto', 'unknown'].includes(current) || people.some((p) => p.id === current)
      ? current
      : 'auto';
  if (choice !== current) localStorage.setItem(storage, choice);
  useSpeakers.setState({ people, lastVoice, choice });
}
export const onSpeakerChange = useSpeakers.subscribe;
export const typedSpeaker = () => useSpeakers.getState().choice;

export function SpeakerPicker() {
  const { choice, lastVoice, people } = useSpeakers();
  const describe = (id: string | null) => {
    if (!id) return '待识别';
    const p = people.find((person) => person.id === id);
    if (!p) return id === 'owner' ? '本人' : '访客';
    const name = p.id === 'owner' ? '本人' : p.name;
    return name === p.alias ? name : name + ' · ' + p.alias;
  };
  const title = choice === 'auto' ? '自动 · ' + describe(lastVoice) : '文字 · ' + describe(choice);
  const person = choice === 'auto' ? lastVoice : choice;
  const alias = people.find((p) => p.id === person)?.alias;
  const caption = choice === 'auto' ? '自动 · ' + (alias || describe(person)) : describe(choice);
  return (
    <label
      data-speaker-picker=""
      title={title + '（仅用于文字输入）'}
      onMouseDown={(e) => e.stopPropagation()}
      className="companion-picker"
    >
      <LuUserRound size={14} aria-hidden />
      <span>{caption}</span>
      <LuChevronDown size={13} aria-hidden />
      <select
        aria-label="文字说话人"
        data-speaker-select=""
        value={choice}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          opacity: 0,
          cursor: 'pointer',
        }}
        onChange={(e) => {
          const choice = e.target.value;
          localStorage.setItem(storage, choice);
          useSpeakers.setState({ choice });
        }}
      >
        <option value="auto">自动（跟随最近语音） · {describe(lastVoice)}</option>
        <optgroup label="指定文字说话人">
          <option value="owner">{describe('owner')}</option>
          {people
            .filter((p) => p.id !== 'owner')
            .map((p) => (
              <option key={p.id} value={p.id}>
                {describe(p.id)}
              </option>
            ))}
          <option value="unknown">访客 · 不使用私人记忆</option>
        </optgroup>
        {!people.length && <option disabled>在菜单「声纹与称呼」中登记</option>}
      </select>
    </label>
  );
}
