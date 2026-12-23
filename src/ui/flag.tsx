import gbeng from 'flag-icons/flags/4x3/gb-eng.svg?raw'
import jp from 'flag-icons/flags/4x3/jp.svg?raw'
import de from 'flag-icons/flags/4x3/de.svg?raw'
import nl from 'flag-icons/flags/4x3/nl.svg?raw'
import nz from 'flag-icons/flags/4x3/nz.svg?raw'
import us from 'flag-icons/flags/4x3/us.svg?raw'
import au from 'flag-icons/flags/4x3/au.svg?raw'
import at from 'flag-icons/flags/4x3/at.svg?raw'
import be from 'flag-icons/flags/4x3/be.svg?raw'
import ca from 'flag-icons/flags/4x3/ca.svg?raw'
import cn from 'flag-icons/flags/4x3/cn.svg?raw'
import cz from 'flag-icons/flags/4x3/cz.svg?raw'
import dk from 'flag-icons/flags/4x3/dk.svg?raw'
import fi from 'flag-icons/flags/4x3/fi.svg?raw'
import fr from 'flag-icons/flags/4x3/fr.svg?raw'
import hk from 'flag-icons/flags/4x3/hk.svg?raw'
import ie from 'flag-icons/flags/4x3/ie.svg?raw'
import it from 'flag-icons/flags/4x3/it.svg?raw'
import no from 'flag-icons/flags/4x3/no.svg?raw'
import ph from 'flag-icons/flags/4x3/ph.svg?raw'
import pl from 'flag-icons/flags/4x3/pl.svg?raw'
import gbsct from 'flag-icons/flags/4x3/gb-sct.svg?raw'
import za from 'flag-icons/flags/4x3/za.svg?raw'
import kr from 'flag-icons/flags/4x3/kr.svg?raw'
import se from 'flag-icons/flags/4x3/se.svg?raw'
import ch from 'flag-icons/flags/4x3/ch.svg?raw'
import tw from 'flag-icons/flags/4x3/tw.svg?raw'
import gb from 'flag-icons/flags/4x3/gb.svg?raw'
import gbwls from 'flag-icons/flags/4x3/gb-wls.svg?raw'
import type { Player } from '../domain/types'
import { countryName, flagOf } from '../domain/brands'

const SVG: Record<string, string> = { 'GB-ENG': gbeng, JP: jp, DE: de, NL: nl, NZ: nz, US: us, AU: au, AT: at, BE: be, CA: ca, CN: cn, CZ: cz, DK: dk, FI: fi, FR: fr, HK: hk, IE: ie, IT: it, NO: no, PH: ph, PL: pl, 'GB-SCT': gbsct, ZA: za, KR: kr, SE: se, CH: ch, TW: tw, GB: gb, 'GB-WLS': gbwls }
const urls = new Map(Object.entries(SVG).map(([c, s]) => [c, `data:image/svg+xml,${encodeURIComponent(s)}`]))
/** Flag of a dart set. Renders nothing when the set has none. */
export function Flag({ p }: { p?: Player }) {
  const code = flagOf(p), src = code && urls.get(code)
  return src ? <img className="flag" src={src} alt={countryName(code)} title={countryName(code)} /> : null
}
