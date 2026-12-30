import { SITE_NAME } from '@suanomics/shared'

const HOME_TITLE = `${SITE_NAME}｜台股開盤前總經重點講義`

export function pageTitle(page?: string): string {
  return page ? `${page}｜${SITE_NAME}` : HOME_TITLE
}
