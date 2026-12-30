type Choice = { value: string; label: string }

// Keep focus on the combobox. Only a committed choice triggers a settings change.
export class Dropdown {
  private button: HTMLButtonElement
  private caption = document.createElement('span')
  private list = document.createElement('div')
  private choices: Choice[] = []
  private active = -1
  private search = ''
  private lastKey = 0
  onchange?: () => void

  constructor(
    id: string | HTMLButtonElement,
    choices: Choice[] = [],
    orientation: 'vertical' | 'horizontal' = 'vertical',
    container: HTMLElement = document.body,
  ) {
    const button = (this.button =
      typeof id === 'string' ? (document.getElementById(id) as HTMLButtonElement) : id)
    const list = this.list
    list.id = button.id + '-list'
    list.className = 'dropdown-menu'
    list.popover = 'auto'
    list.role = 'listbox'
    list.ariaOrientation = orientation
    list.ariaLabel = button.ariaLabel || button.labels?.[0]?.textContent
    container.append(list)
    button.type = 'button'
    button.className = 'dropdown'
    button.role = 'combobox'
    button.ariaHasPopup = 'listbox'
    button.ariaExpanded = 'false'
    button.setAttribute('aria-controls', list.id)
    button.popoverTargetElement = list
    const ns = 'http://www.w3.org/2000/svg'
    const chevron = document.createElementNS(ns, 'svg')
    chevron.setAttribute('viewBox', '0 0 24 24')
    chevron.setAttribute('aria-hidden', 'true')
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', 'm6 9 6 6 6-6')
    chevron.append(path)
    button.append(this.caption, chevron)
    this.setOptions(choices)

    button.onkeydown = (event) => this.keydown(event)
    list.onmousedown = (event) => event.preventDefault()
    list.onclick = (event) => {
      const row = (event.target as Element).closest<HTMLElement>('[role=option]')
      if (row) this.commit(Number(row.dataset.index))
    }
    // Reposition during a card transition, without polling an idle menu.
    const stage = container.closest<HTMLElement>('.stage')
    const observer = stage && new ResizeObserver(this.position)
    const view = container.closest<HTMLElement>('.view')
    list.addEventListener('beforetoggle', (event) => {
      const open = event.newState === 'open'
      button.ariaExpanded = String(open)
      list.inert = !open
      if (open) {
        this.render()
        this.position()
        if (stage) {
          observer?.observe(stage)
          view?.addEventListener('scroll', this.position)
          view?.addEventListener('transitionend', this.position)
        } else {
          window.addEventListener('resize', this.position)
          document.addEventListener('scroll', this.position)
        }
        requestAnimationFrame(() => this.reveal())
      } else {
        window.removeEventListener('resize', this.position)
        document.removeEventListener('scroll', this.position)
        button.removeAttribute('aria-activedescendant')
        this.search = ''
        observer?.disconnect()
        view?.removeEventListener('scroll', this.position)
        view?.removeEventListener('transitionend', this.position)
        // Keep the options alive for the exit transition only.
        queueMicrotask(() => {
          void Promise.allSettled(list.getAnimations().map((a) => a.finished)).then(() => {
            if (list.inert) list.replaceChildren()
          })
        })
      }
    })
  }

  get value() {
    return this.button.value
  }
  set value(value: string) {
    if (value !== this.value) this.select(value)
  }
  set disabled(disabled: boolean) {
    if (disabled) this.list.hidePopover()
    this.button.disabled = disabled
  }
  setOptions(choices: Choice[], value = choices[0]?.value ?? '', placeholder = '') {
    this.choices = choices
    this.select(value, placeholder)
  }
  private select(value: string, placeholder = '') {
    this.list.hidePopover()
    this.button.value = value
    const label = this.choices.find((choice) => choice.value === value)?.label ?? placeholder
    this.caption.textContent = label
    this.caption.title = label
  }
  private commit(index: number) {
    this.list.hidePopover()
    const choice = this.choices[index]
    if (!choice || choice.value === this.value) return
    this.value = choice.value
    this.onchange?.()
  }
  private render() {
    const selected = this.choices.findIndex((choice) => choice.value === this.value)
    this.list.replaceChildren(
      ...this.choices.map(({ label }, index) => {
        const row = document.createElement('div')
        row.id = this.list.id + '-' + index
        row.role = 'option'
        row.dataset.index = String(index)
        row.ariaSelected = String(index === selected)
        row.textContent = label
        return row
      }),
    )
    this.activate(Math.max(0, selected))
  }
  private position = () => {
    const rect = this.button.getBoundingClientRect()
    if (rect.bottom < 0 || rect.top > innerHeight || !rect.width) {
      this.list.hidePopover()
      return
    }
    const horizontal = this.list.ariaOrientation === 'horizontal'
    const gap = 6
    const below = innerHeight - rect.bottom - gap - 8
    const above = rect.top - gap - 8
    const height = horizontal ? 48 : Math.min(280, this.choices.length * 38 + 12)
    const up = below < height && above > below
    const controlWidth = horizontal ? this.button.parentElement!.clientWidth : rect.width
    const width = Math.min(
      innerWidth - 16,
      Math.max(this.button.getRootNode() === document ? 168 : 128, controlWidth),
    )
    Object.assign(this.list.style, {
      transformOrigin: up ? 'center bottom' : 'center top',
      width: width + 'px',
      left: Math.max(8, Math.min(rect.right - width, innerWidth - width - 8)) + 'px',
      top: up ? 'auto' : rect.bottom + gap + 'px',
      bottom: up ? innerHeight - rect.top + gap + 'px' : 'auto',
      maxHeight: Math.min(280, up ? above : below) + 'px',
    })
  }
  private activate(index: number) {
    const rows = this.list.children
    if (!rows[index]) return
    rows[this.active]?.classList.remove('active')
    this.active = index
    rows[index].classList.add('active')
    this.button.setAttribute('aria-activedescendant', rows[index].id)
    this.reveal()
  }
  private reveal() {
    if (this.list.matches(':popover-open'))
      this.list.children[this.active]?.scrollIntoView({ block: 'nearest' })
  }
  private keydown(event: KeyboardEvent) {
    const { key } = event
    const open = this.list.matches(':popover-open')
    if (key === 'Tab' || key === 'Escape') {
      if (open && key === 'Escape') event.preventDefault()
      this.list.hidePopover()
      return
    }
    if (event.metaKey || event.ctrlKey || event.isComposing) return
    if (key === 'Enter' || key === ' ') {
      if (open) {
        event.preventDefault()
        this.commit(this.active)
      }
      return
    }
    const horizontal = this.list.ariaOrientation === 'horizontal'
    const forward = key === 'ArrowDown' || (horizontal && key === 'ArrowRight')
    const backward = key === 'ArrowUp' || (horizontal && key === 'ArrowLeft')
    if (!forward && !backward && key !== 'Home' && key !== 'End' && key.length !== 1) return
    event.preventDefault()
    if (!open) this.list.showPopover()
    const last = this.choices.length - 1
    if (forward || backward) {
      if (open) this.activate(Math.min(last, Math.max(0, this.active + (forward ? 1 : -1))))
    } else if (key === 'Home' || key === 'End') {
      this.activate(key === 'Home' ? 0 : last)
    } else {
      if (event.timeStamp - this.lastKey > 600) this.search = ''
      this.lastKey = event.timeStamp
      this.search += key.toLowerCase()
      this.activate(this.choices.findIndex(({ label }) => label.toLowerCase().startsWith(this.search)))
    }
  }
}
