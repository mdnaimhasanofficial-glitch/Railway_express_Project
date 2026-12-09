import { Router } from 'express';
import { requireRole } from '../../shared/authz';
import { getBookings } from './bookings.controller';

export const bookingsRouter = Router();

// PM-014 booking.view.any: support (operator) and admin.
bookingsRouter.get('/', requireRole('admin', 'operator'), getBookings);
