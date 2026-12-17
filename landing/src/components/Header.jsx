import { Link, useLocation } from 'react-router-dom'
import logo from '../public/img/Logo_TEMPO.PNG'
import { toggleTheme, useIsDark } from '../theme'

export default function Header() {
  const { pathname } = useLocation()
  const dark = useIsDark()

  const GITHUB = 'https://github.com/THD-Spatial-AI/TEMPO'
  const navLinks = [
    { label: 'Features', to: '/features', internal: true },
    { label: 'Interoperability', to: '/interoperability', internal: true },
    { label: 'Documentation', to: '/docs', internal: true },
    { label: 'GitHub', href: GITHUB, external: true },
  ]

  return (
    <header className="bg-surface fixed top-0 w-full z-50 border-b border-black/15">
      <div className="grid grid-cols-3 items-center w-full px-8 h-16">
        {/* Left: logo */}
        <Link to="/" className="flex items-center" aria-label="TEMPO Home">
          <img src={logo} alt="TEMPO logo" className="h-9 w-auto object-contain logo-on-light" />
        </Link>

        {/* Center: TEMPO name */}
        <div className="flex justify-center">
          <Link
            to="/"
            className="text-3xl font-black tracking-tighter text-black uppercase leading-none select-none"
          >
            TEMPO
          </Link>
        </div>

        {/* Right: nav links + theme toggle */}
        <div className="flex justify-end items-center gap-8 h-full">
          <nav className="hidden md:flex space-x-8 h-full items-center">
            {navLinks.map((link) => {
              const isActive = link.internal ? pathname === link.to : false
              const base = 'font-inter font-semibold text-[0.875rem] tracking-tight uppercase'
              const active = 'border-b-2 border-black text-black pb-1'
              const inactive = 'text-black/60 hover:text-black transition-colors duration-200'

              if (link.internal) {
                return (
                  <Link
                    key={link.label}
                    to={link.to}
                    className={`${base} ${isActive ? active : inactive}`}
                  >
                    {link.label}
                  </Link>
                )
              }
              return (
                <a
                  key={link.label}
                  href={link.href}
                  target={link.external ? '_blank' : undefined}
                  rel={link.external ? 'noopener noreferrer' : undefined}
                  className={`${base} ${inactive}`}
                >
                  {link.label}
                </a>
              )
            })}
          </nav>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
            className="flex items-center justify-center w-10 h-10 border border-black/15 text-black hover:bg-surface-container-low transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{dark ? 'light_mode' : 'dark_mode'}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
