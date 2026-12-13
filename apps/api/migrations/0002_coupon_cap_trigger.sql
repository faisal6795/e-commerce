-- A coupon can never be used more than max_uses. The batch that creates an order bumps used_count; when the cap is
-- already reached this aborts that whole batch (no order, no stock taken), so two buyers racing for the last use cannot both win.
CREATE TRIGGER coupons_cap BEFORE UPDATE OF used_count ON coupons
WHEN NEW.max_uses IS NOT NULL AND NEW.used_count > NEW.max_uses
BEGIN
  SELECT RAISE(ABORT, 'coupon exhausted');
END;
