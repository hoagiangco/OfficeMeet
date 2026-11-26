import { Injectable } from '@nestjs/common';
import type { User } from '@officemeet/database';
import type { UserDto } from '@officemeet/shared';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  create(data: { email: string; displayName: string; passwordHash: string }): Promise<User> {
    return this.prisma.user.create({ data });
  }

  static toDto(user: User): UserDto {
    return { id: user.id, email: user.email, displayName: user.displayName };
  }
}
