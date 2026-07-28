import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import App from './App'

// Test de humo: verifica que App renderiza el titulo del proyecto
describe('App', () => {
  it('renders the mapa51 heading', () => {
    render(<App />)
    expect(screen.getByText('mapa51')).toBeInTheDocument()
  })
})
