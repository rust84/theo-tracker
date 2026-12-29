import type { ToiletKind, ToiletPlace } from '@theo/shared'

type PlacePickerProps = {
  kind: ToiletKind
  onPick: (place: ToiletPlace) => void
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
    className: 'bg-gray-200 text-gray-800',
  },
  {
    place: 'accident',
    label: 'Accident',
    className: 'bg-gray-200 text-gray-800',
  },
]

export function PlacePicker({ kind, onPick }: PlacePickerProps) {
  return (
    <div data-kind={kind}>
      {places.map(({ place, label, className }) => (
        <button key={place} type="button" className={className} onClick={() => onPick(place)}>
          {label}
        </button>
      ))}
    </div>
  )
}

export default PlacePicker
