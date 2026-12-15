import { useEffect, useState } from 'react'

const QUERY = '(max-width: 760px)'

/** true khi màn hình hẹp (điện thoại) — để hiển thị giao diện riêng cho iPhone. */
export function useIsMobile() {
  const [mobile, setMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia(QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(QUERY)
    const on = () => setMobile(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return mobile
}
