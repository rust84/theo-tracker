import type { ToiletKind, ToiletPlace } from '@theo/shared'

type PlacePickerProps = {
  kind: ToiletKind
  onPick: (place: ToiletPlace) => void
  onCancel?: () => void
}

const places: { place: ToiletPlace; label: string; className: string }[] = [
  {
    place: 'outside',
    label: 'Outside',
    className: 'bg-green-600 text-white',
  },
  {
    place: 'pad',
    label: 'Pad',
    className: 'bg-poo-soft text-ink',
  },
  {
    place: 'accident',
    label: 'Accident',
    className: 'bg-red-100 text-red-800',
  },
]

const placeButtonClass = 'min-h-16 rounded-2xl font-bold text-lg'

export function PlacePicker({ kind, onPick, onCancel }: PlacePickerProps) {
  return (
    <div data-kind={kind} className="grid gap-3 p-4">
      {places.map(({ place, label, className }) => (
        <button
          key={place}
          type="button"
          className={`${placeButtonClass} ${className}`}
          onClick={() => onPick(place)}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        className="rounded-xl px-3 py-2 text-sm text-ink/70 underline"
        onClick={onCancel}
      >
        Cancel
      </button>
    </div>
  )
}

export default PlacePicker
