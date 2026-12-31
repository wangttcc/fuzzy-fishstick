import { useId } from 'react'
import type { CompanionMood } from '../context/CompanionContext'

/**
 * Hand-crafted Japanese Manga Ink Whale Girl illustration with 4 reactive moods.
 * Renders cleanly with theme CSS variables so it adapts to all 5 themes.
 */
export function WhaleGirlPortrait({ mood }: { mood: CompanionMood }) {
  const toneId = useId()
  const isSleeping = mood === 'sleeping'
  const isCheering = mood === 'cheering'
  const isThinking = mood === 'thinking'

  return (
    <svg
      viewBox="0 0 260 280"
      className="w-full h-full select-none"
      role="img"
      aria-label={`鲸鱼娘 - ${mood}`}
    >
      {/* Subtle screentone backdrop arc */}
      <defs>
        <pattern id={toneId} width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="var(--border-color)" opacity="0.1" />
        </pattern>
      </defs>
      <rect x="0" y="0" width="260" height="280" fill={`url(#${toneId})`} />

      {/* Cheering sparkles */}
      {isCheering && (
        <g stroke="var(--accent)" strokeWidth="2.6" strokeLinecap="round">
          <path d="M40 54 L46 66 L58 72 L46 78 L40 90 L34 78 L22 72 L34 66 Z" fill="var(--accent-soft)" />
          <path d="M220 44 L224 52 L232 56 L224 60 L220 68 L216 60 L208 56 L216 52 Z" fill="var(--accent-soft)" />
          <path d="M62 28 L64 34 L70 36 L64 38 L62 44 L60 38 L54 36 L60 34 Z" fill="var(--accent)" />
        </g>
      )}

      {/* Whale tail sweeping behind right */}
      <path
        d="M168 205 C208 195, 224 166, 226 140 C236 146, 246 140, 250 128 C236 128, 226 132, 220 138 C214 126, 200 116, 186 116 C198 130, 204 140, 206 148 C200 166, 186 184, 162 190 Z"
        fill="#243B5C"
        stroke="var(--border-color)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M174 198 C200 190, 214 170, 218 150"
        stroke="#4A7DA8"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />

      {/* Back hair volume */}
      <path
        d="M72 110 C54 140, 50 185, 62 222 L196 222 C208 182, 200 136, 182 108 Z"
        fill="#1E3250"
        stroke="var(--border-color)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />

      {/* Whale-fin ear accessories */}
      <path
        d="M78 96 C54 90, 38 100, 36 116 C52 114, 68 112, 78 106 Z"
        fill="#2F5D8A"
        stroke="var(--border-color)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M178 96 C202 90, 218 100, 220 116 C204 114, 188 112, 178 106 Z"
        fill="#2F5D8A"
        stroke="var(--border-color)"
        strokeWidth="3"
        strokeLinejoin="round"
      />

      {/* Gold ribbon clips */}
      <g fill="#EAB308" stroke="var(--border-color)" strokeWidth="2.4" strokeLinejoin="round">
        <path d="M84 74 L70 64 L72 80 Z" />
        <path d="M84 74 L96 66 L94 82 Z" />
        <circle cx="84" cy="74" r="3.5" />
        <path d="M172 74 L186 64 L184 80 Z" />
        <path d="M172 74 L160 66 L162 82 Z" />
        <circle cx="172" cy="74" r="3.5" />
      </g>

      {/* Body / Academy maid blouse */}
      <path
        d="M84 184 L68 242 L190 242 L172 184 C154 176, 102 176, 84 184 Z"
        fill="#1E3250"
        stroke="var(--border-color)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      {/* White crisp apron */}
      <path
        d="M98 188 L88 242 L168 242 L158 188 Z"
        fill="#FFFFFF"
        stroke="var(--border-color)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Collar & cute blue ribbon */}
      <path
        d="M104 176 L128 198 L152 176"
        fill="#FFFFFF"
        stroke="var(--border-color)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path
        d="M128 194 L112 186 L114 202 Z M128 194 L144 186 L142 202 Z"
        fill="var(--accent)"
        stroke="var(--border-color)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Tiny whale emblem on apron */}
      <ellipse cx="128" cy="222" rx="10" ry="6" fill="var(--accent)" opacity="0.85" />
      <path d="M136 221 L143 216 L141 225 Z" fill="var(--accent)" opacity="0.85" />

      {/* Face group (tilted slightly on desk when sleeping) */}
      <g transform={isSleeping ? 'translate(10, 48) rotate(-8 128 120)' : undefined}>
        {/* Neck */}
        <rect x="118" y="156" width="20" height="24" fill="#FFF1E6" stroke="var(--border-color)" strokeWidth="2.6" />

        {/* Head */}
        <ellipse cx="128" cy="116" rx="48" ry="46" fill="#FFF5EC" stroke="var(--border-color)" strokeWidth="3.2" />

        {/* Ahoge curl */}
        <path
          d="M128 64 C124 44, 146 36, 150 52"
          fill="none"
          stroke="var(--border-color)"
          strokeWidth="3.2"
          strokeLinecap="round"
        />

        {/* Hair top & bangs */}
        <path
          d="M78 112 C74 72, 98 58, 128 58 C158 58, 182 72, 178 112 C170 96, 158 92, 148 106 C140 94, 130 92, 122 108 C114 94, 100 94, 92 108 C86 100, 82 102, 78 112 Z"
          fill="#243B5C"
          stroke="var(--border-color)"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        {/* Hair highlight */}
        <path
          d="M100 76 C114 70, 140 70, 156 78"
          fill="none"
          stroke="#6AA2CA"
          strokeWidth="4"
          strokeLinecap="round"
          opacity="0.7"
        />

        {/* Blush */}
        <ellipse cx="96" cy="130" rx="8" ry="4" fill="#F4978E" opacity="0.5" />
        <ellipse cx="160" cy="130" rx="8" ry="4" fill="#F4978E" opacity="0.5" />

        {/* Eyes by mood */}
        {isSleeping ? (
          <g stroke="var(--border-color)" strokeWidth="3" strokeLinecap="round" fill="none">
            <path d="M98 118 Q108 124 118 118" />
            <path d="M138 118 Q148 124 158 118" />
          </g>
        ) : isCheering ? (
          <g stroke="var(--border-color)" strokeWidth="3.2" strokeLinecap="round" fill="none">
            <path d="M98 120 Q108 108 118 120" />
            <path d="M138 120 Q148 108 158 120" />
          </g>
        ) : (
          <g>
            <ellipse cx="108" cy="119" rx="9" ry="10.5" fill="#1E3A5F" stroke="var(--border-color)" strokeWidth="2.4" />
            <ellipse cx="148" cy="119" rx="9" ry="10.5" fill="#1E3A5F" stroke="var(--border-color)" strokeWidth="2.4" />
            <circle cx="108" cy="122" r="4.5" fill="var(--accent)" />
            <circle cx="148" cy="122" r="4.5" fill="var(--accent)" />
            <circle cx="105" cy="115" r="2.8" fill="#FFFFFF" />
            <circle cx="145" cy="115" r="2.8" fill="#FFFFFF" />
          </g>
        )}

        {/* Round glasses in thinking mode */}
        {isThinking && (
          <g fill="none" stroke="var(--border-color)" strokeWidth="2.4">
            <circle cx="108" cy="119" r="14" />
            <circle cx="148" cy="119" r="14" />
            <path d="M122 119 L134 119" />
          </g>
        )}

        {/* Mouth by mood */}
        {isCheering ? (
          <path d="M116 138 Q128 152 140 138 Z" fill="#F08080" stroke="var(--border-color)" strokeWidth="2.5" strokeLinejoin="round" />
        ) : isThinking ? (
          <path d="M122 142 Q128 139 135 142" fill="none" stroke="var(--border-color)" strokeWidth="2.6" strokeLinecap="round" />
        ) : isSleeping ? (
          <circle cx="128" cy="142" r="3.2" fill="#F08080" stroke="var(--border-color)" strokeWidth="1.8" />
        ) : (
          <path d="M120 139 Q128 146 136 139" fill="none" stroke="var(--border-color)" strokeWidth="2.6" strokeLinecap="round" />
        )}
      </g>

      {/* Pose arms / props */}
      {isCheering && (
        <g>
          {/* Raised triumphant hand */}
          <circle cx="62" cy="164" r="12" fill="#FFF5EC" stroke="var(--border-color)" strokeWidth="3" />
          <path d="M70 172 L90 198" stroke="#1E3250" strokeWidth="14" strokeLinecap="round" />
          <path d="M70 172 L90 198" stroke="var(--border-color)" strokeWidth="3" strokeLinecap="round" />
        </g>
      )}

      {isThinking && (
        <g>
          {/* Hand touching chin */}
          <circle cx="152" cy="162" r="10" fill="#FFF5EC" stroke="var(--border-color)" strokeWidth="2.6" />
        </g>
      )}

      {/* Study desk foreground */}
      <rect x="0" y="236" width="260" height="44" fill="#E6DFCE" stroke="var(--border-color)" strokeWidth="3.2" />
      <line x1="0" y1="246" x2="260" y2="246" stroke="var(--border-color)" strokeWidth="1.5" opacity="0.35" />

      {/* Open notebook on desk */}
      <path
        d="M52 248 L124 236 L196 248 L124 264 Z"
        fill="#FFFFFF"
        stroke="var(--border-color)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <line x1="124" y1="236" x2="124" y2="264" stroke="var(--border-color)" strokeWidth="2" />
      <line x1="78" y1="246" x2="112" y2="253" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
      <line x1="136" y1="252" x2="168" y2="246" stroke="var(--text-secondary)" strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />

      {/* Fountain pen on desk */}
      <line x1="176" y1="258" x2="218" y2="242" stroke="var(--border-color)" strokeWidth="4" strokeLinecap="round" />
      <line x1="176" y1="258" x2="218" y2="242" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />

      {/* Small book stack */}
      <rect x="14" y="218" width="38" height="10" rx="2" fill="var(--accent)" stroke="var(--border-color)" strokeWidth="2.4" />
      <rect x="10" y="228" width="42" height="10" rx="2" fill="#FFFFFF" stroke="var(--border-color)" strokeWidth="2.4" />
    </svg>
  )
}
