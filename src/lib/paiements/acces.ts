// Ce qui relie une ligne d'achat (order_items) à une formation, écrit une seule fois pour toutes les requêtes :
// - le produit ou le prix du fournisseur noté dans la fiche de la formation (products.payment_ref) ;
// - un accès offert à la formation depuis l'admin (formation:<id>) ;
// - un produit qui ouvre tout l'espace (table acces_global), ou un accès offert à tout l'espace (espace:tout).
export const REF_TOUT = 'espace:tout';

export function ligneOuvre(i: string, p: string): string {
  return `(${i}.product_uuid = ${p}.payment_ref or ${i}.product_uuid = 'formation:' || ${p}.id::text
    or ${i}.product_uuid = '${REF_TOUT}' or ${i}.product_uuid in (select product_uuid from acces_global))`;
}
