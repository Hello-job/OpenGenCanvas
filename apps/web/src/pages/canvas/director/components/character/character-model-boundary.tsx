import { Component, type ReactNode } from 'react'

type CharacterModelBoundaryProps = {
  children: ReactNode
  fallback: ReactNode
}

export class CharacterModelBoundary extends Component<
  CharacterModelBoundaryProps,
  { hasError: boolean }
> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children
  }
}
