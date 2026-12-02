-- 2026-12-02 (Ahmed): owner@gmail.com becomes the active "شريك" (Partner) account,
-- and the private photo/music bucket the app uploads to is restored.

UPDATE public.user_profiles
   SET is_active = true, display_name = 'شريك', first_name = 'شريك'
 WHERE email = 'owner@gmail.com';

INSERT INTO public.user_roles (user_id, role_id)
SELECT up.id, r.id FROM public.user_profiles up JOIN public.roles r ON r.name = 'Partner'
 WHERE up.email = 'owner@gmail.com'
   AND NOT EXISTS (SELECT 1 FROM public.user_roles x WHERE x.user_id = up.id AND x.role_id = r.id);

INSERT INTO public.user_branches (user_id, branch_id, is_default)
SELECT up.id, b.id, true FROM public.user_profiles up CROSS JOIN public.branches b
 WHERE up.email = 'owner@gmail.com'
   AND NOT EXISTS (SELECT 1 FROM public.user_branches x WHERE x.user_id = up.id AND x.branch_id = b.id);

-- Product photos, QR menu backgrounds and music: private bucket, read through signed links.
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('product-images', 'product-images', false, 15728640)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "product images read by staff" ON storage.objects;
CREATE POLICY "product images read by staff" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'product-images');
DROP POLICY IF EXISTS "product images insert by product managers" ON storage.objects;
CREATE POLICY "product images insert by product managers" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'product-images' AND (public.is_super_admin() OR public.has_permission('products.create') OR public.has_permission('products.update')));
DROP POLICY IF EXISTS "product images update by product managers" ON storage.objects;
CREATE POLICY "product images update by product managers" ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'product-images' AND (public.is_super_admin() OR public.has_permission('products.update')))
WITH CHECK (bucket_id = 'product-images' AND (public.is_super_admin() OR public.has_permission('products.update')));
DROP POLICY IF EXISTS "product images delete by product managers" ON storage.objects;
CREATE POLICY "product images delete by product managers" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'product-images' AND (public.is_super_admin() OR public.has_permission('products.update')));
