type IconProps = {
  size?: number
}

function iconProps(size: number) {
  return {
    'aria-hidden': true,
    focusable: false,
    width: size,
    height: size,
    viewBox: '0 0 24 24',
  } as const
}

export function PeeIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <path
        d="M12 2.2C12 2.2 5.2 9.9 5.2 14.7a6.8 6.8 0 0 0 13.6 0C18.8 9.9 12 2.2 12 2.2Z"
        fill="#6FA8DC"
      />
      <ellipse
        cx="9.1"
        cy="14.8"
        rx="1.7"
        ry="2.5"
        fill="#AECCF2"
        transform="rotate(-18 9.1 14.8)"
      />
    </svg>
  )
}

export function PooIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <ellipse cx="12" cy="17.6" rx="7.6" ry="4.4" fill="#A9714B" />
      <circle cx="12" cy="12.6" r="4.4" fill="#B98355" />
      <circle cx="12" cy="8.2" r="2.8" fill="#C79A6B" />
      <circle cx="14.8" cy="6.4" r="1.6" fill="#C79A6B" />
      <ellipse cx="10.1" cy="12.6" rx="1.35" ry="1.7" fill="#5C3A1E" />
      <ellipse cx="13.9" cy="12.6" rx="1.35" ry="1.7" fill="#5C3A1E" />
      <circle cx="10.5" cy="12.1" r="0.5" fill="#FFFFFF" />
      <circle cx="14.3" cy="12.1" r="0.5" fill="#FFFFFF" />
      <circle cx="7.9" cy="14.6" r="1.1" fill="#E8A161" opacity="0.7" />
      <circle cx="16.1" cy="14.6" r="1.1" fill="#E8A161" opacity="0.7" />
      <path
        d="M10.8 15.4c.7.8 1.7.8 2.4 0"
        fill="none"
        stroke="#5C3A1E"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function AteIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <circle cx="7.4" cy="6.8" r="1.3" fill="#A9714B" />
      <circle cx="12" cy="5.6" r="1.3" fill="#B98355" />
      <circle cx="16.4" cy="7.4" r="1.3" fill="#A9714B" />
      <circle cx="9.8" cy="9.4" r="1.3" fill="#B98355" />
      <circle cx="14.2" cy="9.8" r="1.3" fill="#C79A6B" />
      <path
        d="M4.6 13h14.8a7.4 6.2 0 0 1-14.8 0Z"
        fill="#F2C879"
        stroke="#8B5E34"
        strokeWidth="1.4"
      />
      <rect x="3.4" y="11.4" width="17.2" height="2.4" rx="1.2" fill="#8B5E34" />
    </svg>
  )
}

export function WokeIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <path d="M12 7.2V4.6" stroke="#E8A161" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6.4 9.4 4.8 7.8" stroke="#E8A161" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M17.6 9.4 19.2 7.8" stroke="#E8A161" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="6.4" cy="5.6" r="1.9" fill="#E8A161" />
      <circle cx="17.6" cy="5.6" r="1.9" fill="#E8A161" />
      <circle cx="12" cy="12.6" r="6.6" fill="#F2C879" stroke="#8B5E34" strokeWidth="1.6" />
      <path
        d="M12 9.8v3l2.2 1.4"
        fill="none"
        stroke="#5C3A1E"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function SleepIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <path
        d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"
        fill="#F2C879"
        stroke="#8B5E34"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="18" cy="5" r="1.1" fill="#E8A161" />
      <circle cx="21" cy="8.5" r="0.8" fill="#E8A161" />
    </svg>
  )
}

export function WalkIcon({ size = 30 }: IconProps) {
  return (
    <svg {...iconProps(size)}>
      <circle cx="13.2" cy="4.8" r="2.2" fill="#8B5E34" />
      <path
        d="M12.4 8.2 10 13l3.5 2.1-2.2 5.4M10.4 10.2 6 12.4M13.5 15.1l4.4 1.3M12 15.2l-4.7 4.5"
        fill="none"
        stroke="#8B5E34"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
