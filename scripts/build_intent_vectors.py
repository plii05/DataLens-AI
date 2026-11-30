"""Fit the small unlabelled support-language corpus used in the browser demo."""
import json
import re
from pathlib import Path
import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer

ROOT = Path(__file__).resolve().parents[1]

# Unlabelled topic paragraphs. No example-to-intent training targets.
CORPUS = """
refund return reimbursement money back purchase returned 退款退货 退钱
return unused item refund cancel purchase parcel return label 退货 运费
exchange unwanted damaged item return refund reimbursement 退换货 退款
refund timeline original payment method money pending reimbursement 退款到账
when will money be credited back after cancellation refund reversal 取消退款
send item back request a return merchandise refund for broken product 退货退款
where is my parcel shipping order tracking delivery courier 物流配送 查快递
package has not arrived shipping delivery carrier lost parcel 物流查询 包裹丢失
shipment shipping address change delivery tracking parcel dispatch 送货地址
tracking number courier transit delivery delayed package lost 发货延期
expedited shipping service carrier shipment dispatched freight 物流配送 运单
delivery time package arriving late expected arrival parcel tracking 到货时间
account login authentication password reset sign in credentials 账户登录 密码
locked out profile account recovery identity verification login access 账户恢复
lost security key multi factor two factor recovery account login 账户验证
change registered email recover account disabled login reset password 账户密码
cannot access profile forgot passcode sign in blocked login 账号找回
sign in passkey device authenticator recovery code login account 账号登录
billing invoice receipt tax vat statement payment charge 账单发票
charged twice card double charge unexpected subscription debit 账单扣款
invoice amount tax incorrect fee charge dispute bill billing 账单异常
payment method failed transaction invoice credit card billing 支付失败
billing cycle renewal subscription cost charged invoice due date 账单周期
issue tax invoice business receipt for a card payment 开具发票
contact agent for customer support about an order help with request 客服咨询
recent order help please check what happened find more information 查订单
""".strip().splitlines()


def terms(text):
    words = re.findall(r'[a-z0-9]+|[\u3400-\u9fff]+', text.lower())
    return [term for word in words for term in (
        [word[i:i+2] for i in range(len(word)-1)] or [word]
        if '\u3400' <= word[0] <= '\u9fff' else [word]
    )]


def main():
    vectorizer = TfidfVectorizer(analyzer=terms, sublinear_tf=True)
    matrix = vectorizer.fit_transform(CORPUS)
    svd = TruncatedSVD(8, random_state=7).fit(matrix)
    vocab = {str(term): [round(float(idf),6), *np.round(svd.components_[:,i],6).tolist()]
             for i,(term,idf) in enumerate(zip(vectorizer.get_feature_names_out(), vectorizer.idf_))}
    out = {'version':'support-lsa-v1','dimensions':8,'documents':len(CORPUS),'terms':vocab}
    (ROOT/'dist/data/intent-vectors.json').write_text(json.dumps(out,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf-8')

if __name__ == '__main__':
    main()
