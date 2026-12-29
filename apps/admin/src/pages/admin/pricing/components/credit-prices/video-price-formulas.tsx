import { FormSelect } from '@/components/ui/form-select'
import type { CreditPriceRule } from '@opengencanvas/client/types/credits'

type Estimate = NonNullable<CreditPriceRule['estimate']>

export function VideoPriceFormulas({
  action,
  accountPricing,
  seedance,
  estimate,
  settlement,
  changeEstimate,
  changeSettlement,
}: {
  action: CreditPriceRule['action']
  accountPricing: boolean
  seedance: boolean
  estimate?: Estimate['formula']
  settlement?: CreditPriceRule['settlement']
  changeEstimate: (value: Estimate['formula'] | undefined) => void
  changeSettlement: (value: CreditPriceRule['settlement']) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-2">
        预估公式
        <FormSelect
          aria-label="预估公式"
          value={estimate ?? ''}
          onValueChange={(value) => changeEstimate((value || undefined) as typeof estimate)}
        >
          <option value="">按实际用量</option>
          <option value="output_seconds">生成时长</option>
          {action === 'video_reference' && (
            <option value="output_and_reference_seconds">生成时长 + 参考时长</option>
          )}
          {seedance && <option value="seedance_pixel_frames">Seedance 像素帧 Token</option>}
        </FormSelect>
      </label>
      {(accountPricing || estimate === 'seedance_pixel_frames') && (
        <label className="grid gap-2">
          结算公式
          <FormSelect
            aria-label="结算公式"
            value={settlement ?? ''}
            onValueChange={(value) => changeSettlement((value || undefined) as typeof settlement)}
          >
            <option value="">输入和输出 Token</option>
            {accountPricing && estimate !== 'seedance_pixel_frames' && (
              <option value="apimart_billed_tokens">按渠道回执 Token</option>
            )}
            {estimate === 'seedance_pixel_frames' && (
              <option value="seedance_pixel_frames">实测 Token，缺失时按公式</option>
            )}
          </FormSelect>
        </label>
      )}
    </div>
  )
}
